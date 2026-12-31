import type { CheckMode, CheckTextResponse, ConnectionTestResult } from '../../src/shared/types';
import { runLlmProofread, type LlmTransport } from './llmRunner';

export interface ClaudeCheckOptions {
  model: string;
  apiKey: string;
  text: string;
  language: string;
  mode?: CheckMode;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const ANTHROPIC_API_BASE = 'https://api.anthropic.com/v1';

export function createClaudeTransport(args: {
  model: string;
  apiKey: string;
  fetchFn: typeof fetch;
}): LlmTransport {
  const endpoint = `${ANTHROPIC_API_BASE}/messages`;
  return async ({ systemPrompt, userPrompt, signal }) => {
    try {
      const bodyPayload: Record<string, unknown> = {
        model: args.model,
        max_tokens: 2048,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      };
      // Claude 5+ models reject `temperature` with HTTP 400.
      if (!/^claude-(?:haiku|sonnet|opus|fable)-5/i.test(args.model.trim())) {
        bodyPayload.temperature = 0;
      }

      const res = await args.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': args.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(bodyPayload),
        signal,
      });

      if (!res.ok) {
        const rawMessage = await res.text().catch(() => '');
        return { ok: false, kind: 'http', status: res.status, rawMessage };
      }

      let payload: { content?: Array<{ type?: string; text?: string }> };
      try {
        payload = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
      } catch {
        return { ok: false, kind: 'malformed', rawMessage: 'Claude API returned invalid JSON.' };
      }

      const content =
        payload.content
          ?.filter((b) => b.type === 'text' && typeof b.text === 'string')
          .map((b) => b.text ?? '')
          .join('')
          .trim() ?? '';

      return { ok: true, text: content };
    } catch (error) {
      return { ok: false, kind: 'network', error };
    }
  };
}

export async function runClaudeCheck(options: ClaudeCheckOptions): Promise<CheckTextResponse> {
  const model = options.model.trim() || 'claude-haiku-5-5';
  const apiKey = options.apiKey.trim();
  const providerLabel = `Anthropic Claude (${model})`;

  if (!apiKey) {
    return {
      ok: false,
      providerId: 'claude-check',
      providerLabel: 'Anthropic Claude',
      isExternal: true,
      issues: [],
      error: {
        code: 'not_configured',
        message: 'An Anthropic API key is required for Claude proofreading.',
        actionHint: 'Enter your Anthropic API key in Settings, or switch to another provider.',
      },
    };
  }

  return runLlmProofread({
    providerId: 'claude-check',
    providerLabel,
    isExternal: true,
    text: options.text,
    language: options.language,
    mode: options.mode,
    maxChunkChars: 4000,
    timeoutMs: options.timeoutMs ?? 25_000,
    idPrefix: 'claude',
    ruleId: 'CLAUDE_CHECK',
    ruleDescription: 'Anthropic Claude context-aware suggestion',
    notFoundHint: 'Check the Claude model ID in Settings (for example: claude-haiku-5-5).',
    signal: options.signal,
    transport: createClaudeTransport({
      model,
      apiKey,
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}

export async function testClaudeConnection(
  apiKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<ConnectionTestResult> {
  const providerLabel = 'Anthropic Claude';
  const trimmedKey = apiKey.trim();

  if (!trimmedKey) {
    return {
      ok: false,
      providerLabel,
      message: 'Enter an Anthropic API key first.',
      code: 'missing_api_key',
    };
  }

  const started = Date.now();
  try {
    const res = await fetchFn(`${ANTHROPIC_API_BASE}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': trimmedKey,
        'anthropic-version': '2023-06-01',
      },
    });
    const latencyMs = Date.now() - started;

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        providerLabel,
        latencyMs,
        message: 'Anthropic API key was rejected.',
        code: 'auth_rejected',
        httpStatus: res.status,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        providerLabel,
        latencyMs,
        message: `Anthropic API returned HTTP ${res.status}.`,
        code: 'http_error',
        httpStatus: res.status,
      };
    }
    return {
      ok: true,
      providerLabel,
      latencyMs,
      message: 'Connected to Anthropic Claude API.',
      code: 'connected',
    };
  } catch {
    return {
      ok: false,
      providerLabel,
      message: 'Could not connect to Anthropic API.',
      code: 'connection_failed',
    };
  }
}
