import type { CheckMode, CheckTextResponse, ConnectionTestResult } from '../../src/shared/types';
import { runLlmProofread, type LlmTransport } from './llmRunner';

export interface GeminiCheckOptions {
  model: string;
  apiKey: string;
  text: string;
  language: string;
  mode?: CheckMode;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function createGeminiTransport(args: {
  model: string;
  apiKey: string;
  responseMimeType?: string;
  fetchFn: typeof fetch;
}): LlmTransport {
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(args.model)}:generateContent`;
  return async ({ systemPrompt, userPrompt, signal }) => {
    try {
      const generationConfig: Record<string, unknown> = { temperature: 0 };
      if (args.responseMimeType) {
        generationConfig.responseMimeType = args.responseMimeType;
      }

      const res = await args.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': args.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
        signal,
      });

      if (!res.ok) {
        const rawMessage = await res.text().catch(() => '');
        return { ok: false, kind: 'http', status: res.status, rawMessage };
      }

      let payload: {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
        promptFeedback?: { blockReason?: string };
      };
      try {
        payload = (await res.json()) as typeof payload;
      } catch {
        return { ok: false, kind: 'malformed', rawMessage: 'Gemini API returned invalid JSON.' };
      }

      const parts = payload.candidates?.[0]?.content?.parts ?? [];
      const content = parts
        .filter((p) => p.thought !== true && typeof p.text === 'string')
        .map((p) => p.text ?? '')
        .join('')
        .trim();

      if (!content) {
        const blockReason = payload.promptFeedback?.blockReason;
        const finishReason = payload.candidates?.[0]?.finishReason;
        if (blockReason || (finishReason && finishReason !== 'STOP')) {
          return {
            ok: false,
            kind: 'malformed',
            rawMessage: `Gemini API did not return text (${blockReason ?? finishReason}).`,
          };
        }
      }

      return { ok: true, text: content };
    } catch (error) {
      return { ok: false, kind: 'network', error };
    }
  };
}

export async function runGeminiCheck(options: GeminiCheckOptions): Promise<CheckTextResponse> {
  const model = options.model.trim() || 'gemini-3.8-flash';
  const apiKey = options.apiKey.trim();
  const providerLabel = `Google Gemini (${model})`;

  if (!apiKey) {
    return {
      ok: false,
      providerId: 'gemini-check',
      providerLabel: 'Google Gemini AI',
      isExternal: true,
      issues: [],
      error: {
        code: 'not_configured',
        message: 'A Google Gemini API key is required for Gemini AI proofreading.',
        actionHint: 'Enter your Gemini API key in Settings, or switch to LanguageTool Public API.',
      },
    };
  }

  return runLlmProofread({
    providerId: 'gemini-check',
    providerLabel,
    isExternal: true,
    text: options.text,
    language: options.language,
    mode: options.mode,
    maxChunkChars: 4000,
    timeoutMs: options.timeoutMs ?? 25_000,
    idPrefix: 'gemini',
    ruleId: 'GEMINI_CHECK',
    ruleDescription: 'Google Gemini contextual suggestion',
    notFoundHint: 'Check the Gemini model ID in Settings (for example: gemini-3.8-flash).',
    signal: options.signal,
    transport: createGeminiTransport({
      model,
      apiKey,
      responseMimeType: 'application/json',
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}

export async function testGeminiConnection(
  model: string,
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const providerLabel = 'Google Gemini AI';
  const trimmedKey = apiKey.trim();
  const trimmedModel = model.trim() || 'gemini-3.8-flash';

  if (!trimmedKey) {
    return {
      ok: false,
      providerLabel,
      message: 'Enter a Google Gemini API key first.',
      code: 'missing_api_key',
    };
  }

  const started = Date.now();
  try {
    const res = await fetchFn(`${GEMINI_API_BASE}/${encodeURIComponent(trimmedModel)}`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': trimmedKey,
      },
    });
    const latencyMs = Date.now() - started;

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        providerLabel,
        latencyMs,
        message: 'Gemini API key was rejected.',
        code: 'auth_rejected',
        httpStatus: res.status,
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        providerLabel,
        latencyMs,
        message: `Model "${trimmedModel}" was not found.`,
        code: 'model_not_found',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        providerLabel,
        latencyMs,
        message: `Gemini API returned HTTP ${res.status}.`,
        code: 'http_error',
        httpStatus: res.status,
      };
    }
    return {
      ok: true,
      providerLabel,
      latencyMs,
      message: `Connected to Google Gemini (${trimmedModel}).`,
      code: 'connected',
    };
  } catch {
    return {
      ok: false,
      providerLabel,
      message: 'Could not connect to Google Gemini API.',
      code: 'connection_failed',
    };
  }
}
