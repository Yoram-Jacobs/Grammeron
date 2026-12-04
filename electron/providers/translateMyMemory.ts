import { validateTranslationLanguages } from '../../src/shared/languages';
import type { ConnectionTestResult, TranslateResponse } from '../../src/shared/types';

export const MYMEMORY_PUBLIC_ENDPOINT = 'https://api.mymemory.translated.net/get';
const MYMEMORY_CHUNK_MAX_CHARS = 450;

export interface MyMemoryOptions {
  text: string;
  sourceLang: string;
  targetLang: string;
  contactEmail?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

interface MyMemoryApiResponse {
  responseData?: {
    translatedText?: unknown;
  };
  quotaFinished?: unknown;
  responseStatus?: unknown;
  responseDetails?: unknown;
  matches?: Array<{ translation?: unknown }>;
}

export function splitTextIntoChunks(text: string, maxChars = MYMEMORY_CHUNK_MAX_CHARS): string[] {
  if (text.length <= maxChars) {
    return [text];
  }
  const chunks: string[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    let end = Math.min(cursor + maxChars, text.length);
    if (end < text.length) {
      const slice = text.slice(cursor, end);
      const breakCandidates = [
        slice.lastIndexOf('\n'),
        slice.lastIndexOf('. '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('? '),
        slice.lastIndexOf(' '),
      ];
      const bestBreak = Math.max(...breakCandidates);
      if (bestBreak > Math.floor(maxChars * 0.4)) {
        end = cursor + bestBreak + 1;
      }
    }
    chunks.push(text.slice(cursor, end));
    cursor = end;
  }
  return chunks;
}

export async function runMyMemoryTranslate(options: MyMemoryOptions): Promise<TranslateResponse> {
  const providerLabel = 'MyMemory Public API';

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId: 'mymemory-public',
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

  const langValidation = validateTranslationLanguages(
    'mymemory-public',
    options.sourceLang,
    options.targetLang,
  );
  if (!langValidation.valid) {
    return {
      ok: false,
      providerId: 'mymemory-public',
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

  const chunks = splitTextIntoChunks(options.text);
  const fetchImpl = options.fetchFn ?? fetch;
  const translatedChunks: string[] = [];
  const alternatives: string[] = [];

  for (const chunk of chunks) {
    if (!chunk.trim()) {
      translatedChunks.push(chunk);
      continue;
    }

    const url = new URL(MYMEMORY_PUBLIC_ENDPOINT);
    url.searchParams.set('q', chunk);
    url.searchParams.set('langpair', `${options.sourceLang}|${options.targetLang}`);
    if (options.contactEmail?.trim()) {
      url.searchParams.set('de', options.contactEmail.trim());
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);

    try {
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      const rawText = await response.text();
      if (response.status === 429) {
        return {
          ok: false,
          providerId: 'mymemory-public',
          providerLabel,
          isExternal: true,
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
          error: {
            code: 'rate_limited',
            message: 'MyMemory daily anonymous quota or rate limit was reached.',
            actionHint:
              'Add a contact email in Settings to raise the free quota, or switch to LibreTranslate / DeepL / OpenAI-compatible.',
          },
        };
      }

      let parsed: MyMemoryApiResponse;
      try {
        parsed = JSON.parse(rawText) as MyMemoryApiResponse;
      } catch {
        return {
          ok: false,
          providerId: 'mymemory-public',
          providerLabel,
          isExternal: true,
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
          error: {
            code: 'malformed_response',
            message: 'MyMemory returned invalid JSON.',
          },
        };
      }

      if (parsed.quotaFinished === true) {
        return {
          ok: false,
          providerId: 'mymemory-public',
          providerLabel,
          isExternal: true,
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
          error: {
            code: 'rate_limited',
            message: 'MyMemory free daily quota is exhausted for this address.',
            actionHint: 'Configure another translation provider in Settings.',
          },
        };
      }

      const statusNum = Number(parsed.responseStatus);
      const translatedText = parsed.responseData?.translatedText;
      if (!response.ok || statusNum !== 200 || typeof translatedText !== 'string') {
        const detail =
          typeof translatedText === 'string'
            ? translatedText
            : typeof parsed.responseDetails === 'string'
              ? parsed.responseDetails
              : `HTTP ${response.status}`;
        const isLangError =
          detail.toUpperCase().includes('INVALID') || detail.toUpperCase().includes('LANGUAGE');
        return {
          ok: false,
          providerId: 'mymemory-public',
          providerLabel,
          isExternal: true,
          sourceLang: options.sourceLang,
          targetLang: options.targetLang,
          error: {
            code: isLangError ? 'unsupported_language' : 'provider_error',
            message: `MyMemory error: ${detail}`,
          },
        };
      }

      translatedChunks.push(translatedText);

      if (chunks.length === 1 && Array.isArray(parsed.matches)) {
        for (const m of parsed.matches) {
          if (
            typeof m?.translation === 'string' &&
            m.translation.trim() &&
            m.translation.trim() !== translatedText.trim() &&
            !alternatives.includes(m.translation.trim())
          ) {
            alternatives.push(m.translation.trim());
          }
          if (alternatives.length >= 3) break;
        }
      }
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        providerId: 'mymemory-public',
        providerLabel,
        isExternal: true,
        sourceLang: options.sourceLang,
        targetLang: options.targetLang,
        error: {
          code: 'network_error',
          message: isAbort
            ? 'The request to MyMemory timed out.'
            : `Could not reach MyMemory: ${err instanceof Error ? err.message : 'Network error'}`,
          actionHint: 'Check your internet connection or configure a local LibreTranslate server.',
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    ok: true,
    providerId: 'mymemory-public',
    providerLabel,
    isExternal: true,
    sourceLang: options.sourceLang,
    targetLang: options.targetLang,
    translatedText: translatedChunks.join(''),
    alternatives: alternatives.length > 0 ? alternatives : undefined,
    attribution: 'Translated using MyMemory public API (api.mymemory.translated.net).',
  };
}

export async function testMyMemoryConnection(
  contactEmail?: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const start = Date.now();
  const res = await runMyMemoryTranslate({
    text: 'Hello',
    sourceLang: 'en',
    targetLang: 'es',
    contactEmail,
    fetchFn,
    timeoutMs: 8000,
  });
  const latencyMs = Date.now() - start;
  if (!res.ok) {
    return {
      ok: false,
      providerLabel: 'MyMemory Public API',
      latencyMs,
      message: res.error?.message ?? 'Connection test failed.',
      code: 'connection_failed',
    };
  }
  return {
    ok: true,
    providerLabel: 'MyMemory Public API',
    latencyMs,
    message: 'Connected to MyMemory public translation API.',
    code: 'connected',
  };
}
