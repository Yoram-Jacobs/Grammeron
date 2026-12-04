import { validateTranslationLanguages } from '../../src/shared/languages';
import type { ConnectionTestResult, TranslateResponse } from '../../src/shared/types';

export interface DeepLOptions {
  mode: 'free' | 'pro';
  apiKey: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function toDeepLLang(code: string, isTarget: boolean): string {
  const normalized = code.trim().toUpperCase();
  if (normalized === 'ZH-CN' || normalized === 'ZH') return 'ZH';
  if (isTarget && normalized === 'EN') return 'EN-US';
  if (isTarget && normalized === 'PT') return 'PT-PT';
  return normalized.split('-')[0];
}

function deepLBaseUrl(mode: 'free' | 'pro'): string {
  return mode === 'pro' ? 'https://api.deepl.com/v2' : 'https://api-free.deepl.com/v2';
}

export async function runDeepLTranslate(options: DeepLOptions): Promise<TranslateResponse> {
  const providerLabel = `DeepL API (${options.mode === 'pro' ? 'Pro' : 'Free'})`;

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId: 'deepl',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'empty_text',
        message: 'Enter or provide source text before translating.',
      },
    };
  }

  if (!options.apiKey.trim()) {
    return {
      ok: false,
      providerId: 'deepl',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: 'DeepL API key is not configured.',
        actionHint: 'Add your DeepL API key in Settings, or switch to MyMemory Public API.',
      },
    };
  }

  const langValidation = validateTranslationLanguages(
    'deepl',
    options.sourceLang,
    options.targetLang,
  );
  if (!langValidation.valid) {
    return {
      ok: false,
      providerId: 'deepl',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'unsupported_language',
        message: langValidation.reason ?? 'Invalid language pair.',
        actionHint: langValidation.actionHint,
      },
    };
  }

  const endpoint = `${deepLBaseUrl(options.mode)}/translate`;
  const payload: Record<string, unknown> = {
    text: [options.text],
    target_lang: toDeepLLang(options.targetLang, true),
  };
  if (options.sourceLang !== 'auto') {
    payload.source_lang = toDeepLLang(options.sourceLang, false);
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${options.apiKey.trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        providerId: 'deepl',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'auth_error',
          message: 'DeepL API rejected the API key.',
          actionHint: 'Check whether your key is for DeepL Free or Pro and verify it in Settings.',
        },
      };
    }

    if (res.status === 429 || res.status === 456) {
      return {
        ok: false,
        providerId: 'deepl',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'rate_limited',
          message:
            res.status === 456
              ? 'DeepL character quota exceeded.'
              : 'DeepL rate limit reached.',
        },
      };
    }

    const rawText = await res.text();
    let parsed: {
      translations?: Array<{ text?: unknown; detected_source_language?: unknown }>;
      message?: unknown;
    };
    try {
      parsed = JSON.parse(rawText) as {
        translations?: Array<{ text?: unknown; detected_source_language?: unknown }>;
        message?: unknown;
      };
    } catch {
      return {
        ok: false,
        providerId: 'deepl',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'malformed_response',
          message: 'DeepL returned invalid JSON.',
        },
      };
    }

    if (!res.ok) {
      const msg = typeof parsed.message === 'string' ? parsed.message : `HTTP ${res.status}`;
      return {
        ok: false,
        providerId: 'deepl',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: res.status === 400 ? 'unsupported_language' : 'provider_error',
          message: `DeepL error: ${msg}`,
        },
      };
    }

    const first = parsed.translations?.[0];
    if (typeof first?.text !== 'string') {
      return {
        ok: false,
        providerId: 'deepl',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'malformed_response',
          message: 'DeepL response did not include a translation.',
        },
      };
    }

    return {
      ok: true,
      providerId: 'deepl',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      detectedSourceLang:
        typeof first.detected_source_language === 'string'
          ? first.detected_source_language.toLowerCase()
          : undefined,
      translatedText: first.text,
      attribution: `Translated using ${providerLabel}.`,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      providerId: 'deepl',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'network_error',
        message: isAbort
          ? 'The request to DeepL timed out.'
          : `Could not reach DeepL: ${err instanceof Error ? err.message : 'Network error'}`,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testDeepLConnection(
  mode: 'free' | 'pro',
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  if (!apiKey.trim()) {
    return {
      ok: false,
      providerLabel: 'DeepL API',
      message: 'Enter a DeepL API key first.',
      code: 'missing_api_key',
    };
  }
  const endpoint = `${deepLBaseUrl(mode)}/usage`;
  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(endpoint, {
      headers: { Authorization: `DeepL-Auth-Key ${apiKey.trim()}` },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        ok: false,
        providerLabel: 'DeepL API',
        latencyMs,
        message: `DeepL responded with HTTP ${res.status}.`,
        code: res.status === 401 || res.status === 403 ? 'auth_rejected' : 'http_error',
        httpStatus: res.status,
      };
    }
    const usage = (await res.json()) as {
      character_count?: number;
      character_limit?: number;
    };
    return {
      ok: true,
      providerLabel: 'DeepL API',
      latencyMs,
      message:
        typeof usage.character_count === 'number' && typeof usage.character_limit === 'number'
          ? `Connected (${usage.character_count.toLocaleString()} / ${usage.character_limit.toLocaleString()} chars used).`
          : 'Connected to DeepL API.',
      code: 'connected',
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel: 'DeepL API',
      message: err instanceof Error ? err.message : 'Connection failed.',
      code: 'connection_failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}
