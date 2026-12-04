import type { TranslateResponse } from '../../src/shared/types';
import { createClaudeTransport } from './checkClaude';
import { createGeminiTransport } from './checkGemini';
import { runLlmTranslate } from './llmRunner';

export interface AiTranslateOptions {
  model: string;
  apiKey: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export async function runGeminiTranslate(options: AiTranslateOptions): Promise<TranslateResponse> {
  const model = options.model.trim() || 'gemini-2.5-flash';
  const apiKey = options.apiKey.trim();
  const providerLabel = `Google Gemini (${model})`;

  if (!apiKey) {
    return {
      ok: false,
      providerId: 'gemini-translate',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: 'A Google Gemini API key is required for Gemini translation.',
        actionHint: 'Enter your Gemini API key in Settings.',
      },
    };
  }

  return runLlmTranslate({
    providerId: 'gemini-translate',
    providerLabel,
    isExternal: true,
    text: options.text,
    sourceLang: options.sourceLang,
    targetLang: options.targetLang,
    maxChunkChars: 4000,
    timeoutMs: options.timeoutMs ?? 25_000,
    notFoundHint: 'Check the Gemini model ID in Settings.',
    transport: createGeminiTransport({
      model,
      apiKey,
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}

export async function runClaudeTranslate(options: AiTranslateOptions): Promise<TranslateResponse> {
  const model = options.model.trim() || 'claude-3-5-haiku-latest';
  const apiKey = options.apiKey.trim();
  const providerLabel = `Anthropic Claude (${model})`;

  if (!apiKey) {
    return {
      ok: false,
      providerId: 'claude-translate',
      providerLabel,
      isExternal: true,
      sourceLang: options.sourceLang,
      targetLang: options.targetLang,
      error: {
        code: 'not_configured',
        message: 'An Anthropic API key is required for Claude translation.',
        actionHint: 'Enter your Anthropic API key in Settings.',
      },
    };
  }

  return runLlmTranslate({
    providerId: 'claude-translate',
    providerLabel,
    isExternal: true,
    text: options.text,
    sourceLang: options.sourceLang,
    targetLang: options.targetLang,
    maxChunkChars: 4000,
    timeoutMs: options.timeoutMs ?? 25_000,
    notFoundHint: 'Check the Claude model ID in Settings.',
    transport: createClaudeTransport({
      model,
      apiKey,
      fetchFn: options.fetchFn ?? fetch,
    }),
  });
}
