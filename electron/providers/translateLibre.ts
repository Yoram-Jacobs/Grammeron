import { validateTranslationLanguages } from '../../src/shared/languages';
import type { ConnectionTestResult, TranslateResponse } from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

export interface LibreTranslateOptions {
  baseUrl: string;
  apiKey?: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

function isLoopback(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export async function runLibreTranslate(
  options: LibreTranslateOptions,
): Promise<TranslateResponse> {
  const providerLabel = 'LibreTranslate';

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId: 'libretranslate',
      providerLabel,
      isExternal: !isLoopback(options.baseUrl),
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'empty_text',
        message: 'Enter or provide source text before translating.',
      },
    };
  }

  const urlCheck = validateHttpUrl(options.baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerId: 'libretranslate',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: urlCheck.reason ?? 'LibreTranslate endpoint URL is not configured.',
        actionHint: 'Open Settings and enter your LibreTranslate URL (for example http://localhost:5000).',
      },
    };
  }

  const isLocal = isLoopback(urlCheck.normalized);
  const langValidation = validateTranslationLanguages(
    'libretranslate',
    options.sourceLang,
    options.targetLang,
  );
  if (!langValidation.valid) {
    return {
      ok: false,
      providerId: 'libretranslate',
      providerLabel,
      isExternal: !isLocal,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'unsupported_language',
        message: langValidation.reason ?? 'Invalid language pair.',
        actionHint: langValidation.actionHint,
      },
    };
  }

  const endpoint = urlCheck.normalized.endsWith('/translate')
    ? urlCheck.normalized
    : `${urlCheck.normalized}/translate`;

  const body: Record<string, unknown> = {
    q: options.text,
    source: options.sourceLang.split('-')[0].toLowerCase(),
    target: options.targetLang.split('-')[0].toLowerCase(),
    format: 'text',
  };
  if (options.apiKey?.trim()) {
    body.api_key = options.apiKey.trim();
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        providerId: 'libretranslate',
        providerLabel,
        isExternal: !isLocal,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'auth_error',
          message: 'LibreTranslate rejected the request (missing or invalid API key).',
          actionHint: 'Add or update your LibreTranslate API key in Settings.',
        },
      };
    }

    if (res.status === 429) {
      return {
        ok: false,
        providerId: 'libretranslate',
        providerLabel,
        isExternal: !isLocal,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'rate_limited',
          message: 'LibreTranslate rate limit exceeded.',
        },
      };
    }

    const rawText = await res.text();
    let parsed: {
      translatedText?: unknown;
      detectedLanguage?: { language?: unknown };
      error?: unknown;
    };
    try {
      parsed = JSON.parse(rawText) as {
        translatedText?: unknown;
        detectedLanguage?: { language?: unknown };
        error?: unknown;
      };
    } catch {
      return {
        ok: false,
        providerId: 'libretranslate',
        providerLabel,
        isExternal: !isLocal,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'malformed_response',
          message: 'LibreTranslate returned invalid JSON.',
        },
      };
    }

    if (!res.ok) {
      const errMsg =
        typeof parsed.error === 'string' ? parsed.error : `HTTP ${res.status}`;
      return {
        ok: false,
        providerId: 'libretranslate',
        providerLabel,
        isExternal: !isLocal,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code:
            errMsg.toLowerCase().includes('not supported') || res.status === 400
              ? 'unsupported_language'
              : 'provider_error',
          message: `LibreTranslate error: ${errMsg}`,
        },
      };
    }

    if (typeof parsed.translatedText !== 'string') {
      return {
        ok: false,
        providerId: 'libretranslate',
        providerLabel,
        isExternal: !isLocal,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'malformed_response',
          message: 'LibreTranslate response did not include translatedText.',
        },
      };
    }

    return {
      ok: true,
      providerId: 'libretranslate',
      providerLabel,
      isExternal: !isLocal,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      detectedSourceLang:
        typeof parsed.detectedLanguage?.language === 'string'
          ? parsed.detectedLanguage.language
          : undefined,
      translatedText: parsed.translatedText,
      attribution: isLocal
        ? 'Translated using local LibreTranslate instance.'
        : 'Translated using configured LibreTranslate service.',
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      providerId: 'libretranslate',
      providerLabel,
      isExternal: !isLocal,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'network_error',
        message: isAbort
          ? 'The request to LibreTranslate timed out.'
          : `Could not reach LibreTranslate: ${err instanceof Error ? err.message : 'Network error'}`,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function testLibreTranslateConnection(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const urlCheck = validateHttpUrl(baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerLabel: 'LibreTranslate',
      message: urlCheck.reason ?? 'Invalid URL.',
      code: 'invalid_url',
    };
  }
  const endpoint = `${urlCheck.normalized.replace(/\/translate$/, '')}/languages`;
  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(endpoint, { signal: controller.signal });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        ok: false,
        providerLabel: 'LibreTranslate',
        latencyMs,
        message: `Server returned HTTP ${res.status}.`,
        code: res.status === 401 || res.status === 403 ? 'auth_rejected' : 'http_error',
        httpStatus: res.status,
      };
    }
    const langs = (await res.json()) as unknown;
    return {
      ok: true,
      providerLabel: 'LibreTranslate',
      latencyMs,
      message: Array.isArray(langs)
        ? `Connected (${langs.length} languages supported).`
        : 'Connected to LibreTranslate endpoint.',
      code: 'connected',
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel: 'LibreTranslate',
      message: err instanceof Error ? err.message : 'Connection failed.',
      code: 'connection_failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}
