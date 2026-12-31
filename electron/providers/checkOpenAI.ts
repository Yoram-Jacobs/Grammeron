import type { CheckMode, CheckTextResponse, ConnectionTestResult } from '../../src/shared/types';
import { isLoopbackEndpoint } from '../../src/shared/providerRegistry';
import { validateHttpUrl } from '../ipcValidation';
import {
  parseAiIssuesContent,
  runLlmProofread,
  SEMANTIC_PROOFREAD_SYSTEM_PROMPT,
  type LlmTransport,
} from './llmRunner';

export { parseAiIssuesContent, SEMANTIC_PROOFREAD_SYSTEM_PROMPT };

export interface OpenAICheckOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  text: string;
  language: string;
  mode?: CheckMode;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  providerId?: 'openai-check' | 'local-ollama' | 'groq-check' | 'openrouter-check';
  providerLabel?: string;
  signal?: AbortSignal;
}

export function createOpenAITransport(args: {
  endpoint: string;
  model: string;
  apiKey?: string;
  temperature: number;
  maxTokens?: number;
  fetchFn: typeof fetch;
}): LlmTransport {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (args.apiKey?.trim()) {
    headers.Authorization = `Bearer ${args.apiKey.trim()}`;
  }

  return async ({ systemPrompt, userPrompt, signal }) => {
    try {
      const trimmedModel = args.model.trim();
      const isOfficialOpenAi = /^https:\/\/api\.openai\.com\//i.test(args.endpoint);
      const isOpenAiGpt6 = isOfficialOpenAi && /^gpt-6(?:$|[-.])/i.test(trimmedModel);
      const isOpenAiLegacyReasoning =
        isOfficialOpenAi && /^(?:o[1-9]|gpt-5)(?:$|[-.])/i.test(trimmedModel);

      const payload: Record<string, unknown> = {
        model: args.model,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      };
      if (isOpenAiGpt6) {
        // GPT-6 models reject `temperature` unless `reasoning_effort` is `none`.
        payload.reasoning_effort = 'none';
        payload.temperature = args.temperature;
      } else if (!isOpenAiLegacyReasoning) {
        payload.temperature = args.temperature;
      }
      if (args.maxTokens !== undefined) {
        payload.max_tokens = args.maxTokens;
      }

      const res = await args.fetchFn(args.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal,
      });

      const rawText = await res.text();
      if (!res.ok) {
        return {
          ok: false,
          kind: 'http',
          status: res.status,
          rawMessage: rawText || res.statusText,
        };
      }

      let parsed: { choices?: Array<{ message?: { content?: unknown } }> };
      try {
        parsed = JSON.parse(rawText) as { choices?: Array<{ message?: { content?: unknown } }> };
      } catch {
        return { ok: false, kind: 'malformed', rawMessage: 'Endpoint returned invalid JSON.' };
      }

      const content = parsed?.choices?.[0]?.message?.content;
      if (typeof content !== 'string') {
        return {
          ok: false,
          kind: 'malformed',
          rawMessage: 'Provider response did not include message content.',
        };
      }

      return { ok: true, text: content };
    } catch (error) {
      return { ok: false, kind: 'network', error };
    }
  };
}

export async function runOpenAICheck(options: OpenAICheckOptions): Promise<CheckTextResponse> {
  const providerId = options.providerId ?? 'openai-check';
  const providerLabel = options.providerLabel ?? 'OpenAI-Compatible Checker';

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId,
      providerLabel,
      isExternal: !isLoopbackEndpoint(options.baseUrl),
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
      providerId,
      providerLabel,
      isExternal: true,
      issues: [],
      error: {
        code: 'not_configured',
        message: urlCheck.reason ?? 'OpenAI-compatible endpoint URL is not configured.',
        actionHint: 'Set a valid Base URL, model, and API key in Settings.',
      },
    };
  }

  const isLocal = isLoopbackEndpoint(urlCheck.normalized);
  const model = options.model.trim();
  if (!model) {
    return {
      ok: false,
      providerId,
      providerLabel,
      isExternal: !isLocal,
      issues: [],
      error: {
        code: 'not_configured',
        message: 'Model name is not configured.',
        actionHint: 'Enter a model name (such as gpt-6-luna or llama3.2) in Settings.',
      },
    };
  }

  if (!isLocal && !options.apiKey?.trim()) {
    return {
      ok: false,
      providerId,
      providerLabel,
      isExternal: true,
      issues: [],
      error: {
        code: 'not_configured',
        message: 'API key is required for non-local OpenAI-compatible endpoints.',
        actionHint:
          'Enter your API key in Settings, or switch to LanguageTool Public API / Offline Local Checker.',
      },
    };
  }

  const endpoint = urlCheck.normalized.endsWith('/chat/completions')
    ? urlCheck.normalized
    : `${urlCheck.normalized}/chat/completions`;

  return runLlmProofread({
    providerId,
    providerLabel,
    isExternal: !isLocal,
    text: options.text,
    language: options.language,
    mode: options.mode,
    maxChunkChars: 2200,
    timeoutMs: options.timeoutMs ?? 25_000,
    idPrefix: 'ai',
    ruleId: 'OPENAI_CHECK',
    ruleDescription: 'OpenAI-compatible proofreading suggestion',
    signal: options.signal,
    transport: createOpenAITransport({
      endpoint,
      model,
      apiKey: options.apiKey,
      temperature: providerId === 'local-ollama' ? 0.1 : 0,
      maxTokens: providerId === 'local-ollama' ? 1024 : undefined,
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}

export async function testOpenAIConnection(
  baseUrl: string,
  apiKey?: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const urlCheck = validateHttpUrl(baseUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerLabel: 'OpenAI-Compatible',
      message: urlCheck.reason ?? 'Invalid URL.',
      code: 'invalid_url',
    };
  }
  const isLocal = isLoopbackEndpoint(urlCheck.normalized);
  if (!isLocal && !apiKey?.trim()) {
    return {
      ok: false,
      providerLabel: 'OpenAI-Compatible',
      message: 'Enter an API key first.',
      code: 'missing_api_key',
    };
  }
  const base = urlCheck.normalized.replace(/\/chat\/completions$/, '');
  const hostname = (() => {
    try {
      return new URL(base).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  const isOpenRouter = hostname === 'openrouter.ai' || hostname.endsWith('.openrouter.ai');
  const endpoint = isOpenRouter ? `${base}/auth/key` : `${base}/models`;
  const start = Date.now();
  const headers: Record<string, string> = {};
  if (apiKey?.trim()) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(endpoint, { headers, signal: controller.signal });
    const latencyMs = Date.now() - start;
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        providerLabel: 'OpenAI-Compatible',
        latencyMs,
        message: `API key was rejected (HTTP ${res.status}).`,
        code: 'auth_rejected',
        httpStatus: res.status,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        providerLabel: 'OpenAI-Compatible',
        latencyMs,
        message: `Endpoint returned HTTP ${res.status}.`,
        code: 'http_error',
        httpStatus: res.status,
      };
    }
    return {
      ok: true,
      providerLabel: 'OpenAI-Compatible',
      latencyMs,
      message: 'Endpoint reachable and authorized.',
      code: 'connected',
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel: 'OpenAI-Compatible',
      message: err instanceof Error ? err.message : 'Connection failed.',
      code: 'connection_failed',
    };
  } finally {
    clearTimeout(timeout);
  }
}
