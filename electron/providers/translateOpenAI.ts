import { isLoopbackEndpoint } from '../../src/shared/providerRegistry';
import type { TranslateProviderId, TranslateResponse } from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';
import { createOpenAITransport } from './checkOpenAI';
import { runLlmTranslate } from './llmRunner';

export interface OpenAITranslateOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  providerId?: TranslateProviderId;
  providerLabel?: string;
}

export async function runOpenAITranslate(
  options: OpenAITranslateOptions,
): Promise<TranslateResponse> {
  const providerId = options.providerId ?? 'openai-translate';
  const providerLabel = options.providerLabel ?? 'OpenAI-Compatible Translator';

  if (!options.text.trim()) {
    return {
      ok: false,
      providerId,
      providerLabel,
      isExternal: !isLoopbackEndpoint(options.baseUrl),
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
      providerId,
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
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
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: 'Model name is not configured.',
        actionHint: 'Enter a model name in Settings.',
      },
    };
  }

  if (!isLocal && !options.apiKey?.trim()) {
    return {
      ok: false,
      providerId,
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: 'API key is required for non-local OpenAI-compatible endpoints.',
        actionHint: 'Add your API key in Settings, or switch to MyMemory Public API.',
      },
    };
  }

  const endpoint = urlCheck.normalized.endsWith('/chat/completions')
    ? urlCheck.normalized
    : `${urlCheck.normalized}/chat/completions`;

  return runLlmTranslate({
    providerId,
    providerLabel,
    isExternal: !isLocal,
    text: options.text,
    sourceLang: options.sourceLang,
    targetLang: options.targetLang,
    maxChunkChars: 4000,
    timeoutMs: options.timeoutMs ?? 25_000,
    transport: createOpenAITransport({
      endpoint,
      model,
      apiKey: options.apiKey,
      temperature: 0,
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}
