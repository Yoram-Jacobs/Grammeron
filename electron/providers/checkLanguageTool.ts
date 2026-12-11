import type {
  CheckIssue,
  CheckProviderId,
  CheckTextResponse,
  ConnectionTestResult,
  IssueCategory,
  LanguageOption,
} from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';
import { createLinkedAbortController, splitTextIntoSemanticChunks } from './textChunker';

export const LANGUAGETOOL_PUBLIC_URL = 'https://api.languagetool.org/v2';

interface LanguageToolMatch {
  message?: unknown;
  shortMessage?: unknown;
  offset?: unknown;
  length?: unknown;
  replacements?: Array<{ value?: unknown }>;
  context?: { text?: unknown };
  rule?: {
    id?: unknown;
    description?: unknown;
    issueType?: unknown;
    category?: { id?: unknown; name?: unknown };
  };
}

interface LanguageToolResponse {
  language?: {
    code?: unknown;
    name?: unknown;
    detectedLanguage?: {
      code?: unknown;
      name?: unknown;
      confidence?: unknown;
    };
  };
  matches?: unknown;
}

export function resolveLanguageToolEndpoint(baseUrl: string, path: 'check' | 'languages'): string {
  const clean = baseUrl.replace(/\/+$/, '');
  if (clean.endsWith('/v2')) {
    return `${clean}/${path}`;
  }
  return `${clean}/v2/${path}`;
}

export function mapLanguageToolCategory(
  issueType: unknown,
  categoryId: unknown,
): IssueCategory {
  const typeStr = typeof issueType === 'string' ? issueType.toLowerCase() : '';
  const catStr = typeof categoryId === 'string' ? categoryId.toUpperCase() : '';

  if (typeStr === 'misspelling' || catStr === 'TYPOS') {
    return 'spelling';
  }
  if (
    typeStr === 'typographical' ||
    typeStr === 'whitespace' ||
    catStr === 'PUNCTUATION' ||
    catStr === 'TYPOGRAPHY' ||
    catStr === 'CASING'
  ) {
    return 'punctuation';
  }
  if (
    typeStr === 'style' ||
    typeStr === 'register' ||
    typeStr === 'locale-violation' ||
    catStr === 'STYLE' ||
    catStr === 'REDUNDANCY' ||
    catStr === 'PLAIN_ENGLISH' ||
    catStr === 'COLLOQUIALISMS'
  ) {
    return 'style';
  }
  return 'grammar';
}

export interface LanguageToolCheckOptions {
  providerId: Extract<CheckProviderId, 'languagetool-public' | 'languagetool-custom'>;
  baseUrl: string;
  text: string;
  language: string;
  username?: string;
  apiKey?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const GENERIC_LT_LANG_MAP: Record<string, string> = {
  en: 'en-US',
  de: 'de-DE',
  pt: 'pt-PT',
  pl: 'pl-PL',
  ru: 'ru-RU',
  uk: 'uk-UA',
  ja: 'ja-JP',
  zh: 'zh-CN',
  fil: 'tl-PH',
  'fil-ph': 'tl-PH',
  vi: 'vi-VN',
};

export function normalizeLanguageToolCode(language: string): string {
  const trimmed = (language || 'en-US').trim();
  const lower = trimmed.toLowerCase();
  return GENERIC_LT_LANG_MAP[lower] || trimmed;
}

export async function runLanguageToolCheck(
  options: LanguageToolCheckOptions,
): Promise<CheckTextResponse> {
  const providerLabel =
    options.providerId === 'languagetool-public'
      ? 'LanguageTool Public API'
      : 'Custom LanguageTool Server';

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId: options.providerId,
      providerLabel,
      isExternal: true,
      issues: [],
      error: {
        code: 'empty_text',
        message: 'Enter or paste some text before checking.',
      },
    };
  }

  const urlCheck = validateHttpUrl(options.baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerId: options.providerId,
      providerLabel,
      isExternal: true,
      issues: [],
      error: {
        code: 'not_configured',
        message: urlCheck.reason ?? 'LanguageTool endpoint URL is not configured.',
        actionHint: 'Open Settings to enter a valid http:// or https:// LanguageTool URL.',
      },
    };
  }

  const endpoint = resolveLanguageToolEndpoint(urlCheck.normalized, 'check');
  const fetchImpl = options.fetchFn ?? fetch;
  const chunks = splitTextIntoSemanticChunks(options.text, 15_000);
  const allIssues: CheckIssue[] = [];
  let detectedLanguage: CheckTextResponse['detectedLanguage'];

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx += 1) {
    const chunk = chunks[chunkIdx];
    if (!chunk.text.trim()) continue;
    if (options.signal?.aborted) break;

    const params = new URLSearchParams();
    params.set('text', chunk.text);
    params.set('language', normalizeLanguageToolCode(options.language));

    if (options.username?.trim()) {
      params.set('username', options.username.trim());
    }
    if (options.apiKey?.trim()) {
      params.set('apiKey', options.apiKey.trim());
    }

    const linked = createLinkedAbortController(options.timeoutMs ?? 15_000, options.signal);

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: params.toString(),
        signal: linked.signal,
      });

      if (response.status === 429) {
        if (allIssues.length > 0) {
          return {
            ok: true,
            providerId: options.providerId,
            providerLabel,
            isExternal: true,
            detectedLanguage,
            issues: allIssues,
            warnings: ['LanguageTool rate limit reached on later sections; showing partial results.'],
          };
        }
        return {
          ok: false,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          issues: [],
          error: {
            code: 'rate_limited',
            message: 'LanguageTool rate limit reached. Wait a moment before checking again.',
            actionHint:
              'Wait ~30 seconds, configure a self-hosted LanguageTool server, or switch to the Built-in Local Basic Checker.',
          },
        };
      }

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          issues: [],
          error: {
            code: 'auth_error',
            message: 'Authentication failed with the LanguageTool server.',
            actionHint: 'Verify your username and API key in Settings.',
          },
        };
      }

      const rawBody = await response.text();
      if (!response.ok) {
        const lower = rawBody.toLowerCase();
        if (response.status === 400 && (lower.includes('language') || lower.includes('is not a'))) {
          return {
            ok: false,
            providerId: options.providerId,
            providerLabel,
            isExternal: true,
            issues: [],
            error: {
              code: 'unsupported_language',
              message: `Language "${options.language}" is not supported by this LanguageTool server.`,
              actionHint: 'Choose a supported language such as English (US) or Auto-detect.',
            },
          };
        }
        if (allIssues.length > 0) {
          return {
            ok: true,
            providerId: options.providerId,
            providerLabel,
            isExternal: true,
            detectedLanguage,
            issues: allIssues,
            warnings: [`LanguageTool returned HTTP ${response.status} on later sections; showing partial results.`],
          };
        }
        return {
          ok: false,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          issues: [],
          error: {
            code: 'provider_error',
            message: `LanguageTool returned HTTP ${response.status}: ${rawBody.slice(0, 180) || response.statusText}`,
          },
        };
      }

      let parsed: LanguageToolResponse;
      try {
        parsed = JSON.parse(rawBody) as LanguageToolResponse;
      } catch {
        if (allIssues.length > 0) {
          return {
            ok: true,
            providerId: options.providerId,
            providerLabel,
            isExternal: true,
            detectedLanguage,
            issues: allIssues,
            warnings: ['LanguageTool returned invalid JSON on later sections; showing partial results.'],
          };
        }
        return {
          ok: false,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          issues: [],
          error: {
            code: 'malformed_response',
            message: 'LanguageTool returned invalid JSON.',
          },
        };
      }

      if (!parsed || !Array.isArray(parsed.matches)) {
        return {
          ok: false,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          issues: [],
          error: {
            code: 'malformed_response',
            message: 'LanguageTool response is missing the matches array.',
          },
        };
      }

      for (let i = 0; i < parsed.matches.length; i += 1) {
        const m = parsed.matches[i] as LanguageToolMatch;
        const offset = typeof m?.offset === 'number' ? m.offset : -1;
        const length = typeof m?.length === 'number' ? m.length : -1;
        if (offset < 0 || length < 0 || offset + length > chunk.text.length) {
          continue;
        }

        const globalOffset = offset + chunk.baseOffset;
        const message =
          typeof m.message === 'string' && m.message.trim()
            ? m.message.trim()
            : 'Suggested writing improvement.';
        const shortMessage =
          typeof m.shortMessage === 'string' && m.shortMessage.trim()
            ? m.shortMessage.trim()
            : undefined;
        const ruleId = typeof m.rule?.id === 'string' ? m.rule.id : `LT_RULE_${i + 1}`;
        const ruleDescription =
          typeof m.rule?.description === 'string' ? m.rule.description : message;
        const replacements = Array.isArray(m.replacements)
          ? m.replacements
              .map((r) => (typeof r?.value === 'string' ? r.value : null))
              .filter((val): val is string => val !== null)
              .slice(0, 6)
          : [];

        allIssues.push({
          id: chunks.length > 1 ? `lt-c${chunkIdx + 1}-${i + 1}-${globalOffset}` : `lt-${i + 1}-${globalOffset}`,
          category: mapLanguageToolCategory(m.rule?.issueType, m.rule?.category?.id),
          ruleId,
          ruleDescription,
          message,
          shortMessage,
          offset: globalOffset,
          length,
          originalText: chunk.text.slice(offset, offset + length),
          replacements,
          contextText: typeof m.context?.text === 'string' ? m.context.text : undefined,
          status: 'open',
        });
      }

      if (!detectedLanguage) {
        const detectedSrc = parsed.language?.detectedLanguage ?? parsed.language;
        if (typeof detectedSrc?.code === 'string') {
          detectedLanguage = {
            code: detectedSrc.code,
            name: typeof detectedSrc.name === 'string' ? detectedSrc.name : detectedSrc.code,
            confidence:
              'confidence' in detectedSrc && typeof detectedSrc.confidence === 'number'
                ? detectedSrc.confidence
                : undefined,
          };
        }
      }
    } catch (err) {
      if (!options.signal?.aborted && allIssues.length > 0) {
        return {
          ok: true,
          providerId: options.providerId,
          providerLabel,
          isExternal: true,
          detectedLanguage,
          issues: allIssues,
          warnings: ['Later sections could not be checked; showing partial LanguageTool results.'],
        };
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        providerId: options.providerId,
        providerLabel,
        isExternal: true,
        issues: [],
        error: {
          code: 'network_error',
          message: isAbort
            ? 'The request to LanguageTool timed out.'
            : `Could not reach LanguageTool: ${err instanceof Error ? err.message : 'Unknown network error'}`,
          actionHint:
            'Check your internet connection or endpoint URL, or switch to the Built-in Local Basic Checker for offline checking.',
        },
      };
    } finally {
      linked.dispose();
    }
  }

  allIssues.sort((a, b) => a.offset - b.offset);

  return {
    ok: true,
    providerId: options.providerId,
    providerLabel,
    isExternal: true,
    detectedLanguage,
    issues: allIssues,
  };
}

export async function fetchLanguageToolLanguages(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<LanguageOption[]> {
  const urlCheck = validateHttpUrl(baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return [];
  }
  const endpoint = resolveLanguageToolEndpoint(urlCheck.normalized, 'languages');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(endpoint, { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{ name?: unknown; longCode?: unknown; code?: unknown }>;
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>([
      'auto',
      'en-US',
      'he-IL',
      'th-TH',
      'am-ET',
      'ne-NP',
      'ko-KR',
      'ar',
      'si-LK',
      'ta-IN',
      'fil-PH',
      'vi-VN',
    ]);
    const options: LanguageOption[] = [
      { code: 'auto', name: 'Auto-detect' },
      { code: 'en-US', name: 'English (US)' },
      { code: 'he-IL', name: 'Hebrew (עברית)' },
      { code: 'th-TH', name: 'Thai (ภาษาไทย)' },
      { code: 'am-ET', name: 'Amharic (አማርኛ)' },
      { code: 'ne-NP', name: 'Nepali (नेपाली)' },
      { code: 'ko-KR', name: 'Korean (한국어)' },
      { code: 'ar', name: 'Arabic (العربية)' },
      { code: 'si-LK', name: 'Sinhala (සිංහල)' },
      { code: 'ta-IN', name: 'Tamil (தமிழ்)' },
      { code: 'fil-PH', name: 'Filipino (Tagalog)' },
      { code: 'vi-VN', name: 'Vietnamese (Tiếng Việt)' },
    ];
    for (const item of data) {
      const code = typeof item.longCode === 'string' ? item.longCode : typeof item.code === 'string' ? item.code : '';
      const name = typeof item.name === 'string' ? item.name : code;
      if (code && !seen.has(code)) {
        seen.add(code);
        options.push({ code, name });
      }
    }
    return options;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function testLanguageToolConnection(
  baseUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const urlCheck = validateHttpUrl(baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerLabel: 'LanguageTool',
      message: urlCheck.reason ?? 'Invalid URL.',
      code: 'invalid_url',
    };
  }
  const endpoint = resolveLanguageToolEndpoint(urlCheck.normalized, 'languages');
  const start = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(endpoint, { signal: controller.signal });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return {
        ok: false,
        providerLabel: 'LanguageTool',
        latencyMs,
        message: `Server responded with HTTP ${res.status}.`,
        code: 'http_error',
        httpStatus: res.status,
      };
    }
    const langs = (await res.json()) as unknown;
    if (!Array.isArray(langs)) {
      return {
        ok: false,
        providerLabel: 'LanguageTool',
        latencyMs,
        message: 'Unexpected response format from /languages.',
        code: 'connection_failed',
      };
    }
    return {
      ok: true,
      providerLabel: 'LanguageTool',
      latencyMs,
      message: `Connected (${langs.length} languages available).`,
      code: 'connected',
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel: 'LanguageTool',
      message: err instanceof Error ? err.message : 'Connection failed.',
      code: 'connection_failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}
