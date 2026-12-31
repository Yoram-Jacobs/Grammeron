import { DEFAULT_CHECK_LANGUAGES } from '../../src/shared/languages';
import { runLocalBasicCheck } from '../../src/shared/localChecker';
import {
  getCheckProvider,
  getTranslateProvider,
  isLoopbackEndpoint,
} from '../../src/shared/providerRegistry';
import type {
  AppSettings,
  CheckMode,
  CheckProviderId,
  CheckTextResponse,
  ConnectionTestResult,
  LanguageOption,
  TranslateProviderId,
  TranslateResponse,
} from '../../src/shared/types';
import {
  fetchLanguageToolLanguages,
  LANGUAGETOOL_PUBLIC_URL,
  normalizeLanguageToolCode,
  runLanguageToolCheck,
  testLanguageToolConnection,
} from './checkLanguageTool';
import { runClaudeCheck, testClaudeConnection } from './checkClaude';
import { runGeminiCheck, testGeminiConnection } from './checkGemini';
import { runOpenAICheck, testOpenAIConnection } from './checkOpenAI';
import { runClaudeTranslate, runGeminiTranslate } from './translateAi';
import { runDeepLTranslate, testDeepLConnection } from './translateDeepL';
import { runLibreTranslate, testLibreTranslateConnection } from './translateLibre';
import { runMyMemoryTranslate, testMyMemoryConnection } from './translateMyMemory';
import { runOpenAITranslate } from './translateOpenAI';

export interface ProviderDispatcherHooks {
  ensureLoopbackOllama?: (
    baseUrl: string,
    fetchFn: typeof fetch,
  ) => Promise<{ ok: boolean }>;
}

export function isProviderExternal(url: string): boolean {
  return !isLoopbackEndpoint(url);
}

function mergeWithDeterministicLocalChecks(
  text: string,
  language: string,
  providerRes: CheckTextResponse,
  preferLocalFirst: boolean,
): CheckTextResponse {
  if (!providerRes.ok) {
    return providerRes;
  }
  const localRes = runLocalBasicCheck(text, normalizeLanguageToolCode(language));
  if (!localRes.ok) {
    return providerRes;
  }

  const deterministicLocal = localRes.issues.filter(
    (issue) =>
      issue.ruleId !== 'LOCAL_FUZZY_SPELLING' && issue.ruleId !== 'LOCAL_SYNONYM_SUGGESTION',
  );
  const primary = preferLocalFirst ? deterministicLocal : providerRes.issues;
  const secondary = preferLocalFirst ? providerRes.issues : deterministicLocal;

  const merged = [...primary];
  for (const candidate of secondary) {
    const overlaps = merged.some(
      (existing) =>
        candidate.offset < existing.offset + existing.length &&
        existing.offset < candidate.offset + candidate.length,
    );
    if (!overlaps) {
      merged.push(candidate);
    }
  }
  merged.sort((a, b) => a.offset - b.offset);
  return { ...providerRes, issues: merged };
}

interface CheckAdapterArgs {
  text: string;
  language: string;
  mode?: CheckMode;
  settings: AppSettings;
  fetchFn: typeof fetch;
  signal?: AbortSignal;
  hooks?: ProviderDispatcherHooks;
}

type CheckAdapter = (args: CheckAdapterArgs) => Promise<CheckTextResponse>;

const CHECK_ADAPTERS: Record<CheckProviderId, CheckAdapter> = {
  'local-basic': async ({ text, language }) => runLocalBasicCheck(text, language),

  'languagetool-public': async ({ text, language, fetchFn, signal }) => {
    const ltRes = await runLanguageToolCheck({
      providerId: 'languagetool-public',
      baseUrl: LANGUAGETOOL_PUBLIC_URL,
      text,
      language,
      fetchFn,
      signal,
    });
    const localRes = runLocalBasicCheck(text, normalizeLanguageToolCode(language));
    if (!ltRes.ok && ltRes.error?.code === 'network_error' && localRes.ok) {
      return {
        ...localRes,
        warnings: [
          'LanguageTool Public API was unreachable; showing built-in local checks instead.',
          ...(localRes.warnings ?? []),
        ],
      };
    }
    return ltRes;
  },

  'languagetool-custom': ({ text, language, settings, fetchFn, signal }) =>
    runLanguageToolCheck({
      providerId: 'languagetool-custom',
      baseUrl: settings.languageToolCustomUrl,
      text,
      language,
      username: settings.languageToolUsername,
      apiKey: settings.languageToolApiKey,
      fetchFn,
      signal,
    }),

  'local-ollama': async ({ text, language, mode, settings, fetchFn, signal, hooks }) => {
    const model = settings.localOllamaModel.trim() || 'qwen2.5:3b';
    const invoke = () =>
      runOpenAICheck({
        baseUrl: settings.localOllamaUrl,
        model,
        apiKey: '',
        text,
        language,
        mode,
        fetchFn,
        timeoutMs: 180_000,
        providerId: 'local-ollama',
        providerLabel: `Local AI (${model})`,
        signal,
      });

    let aiRes = await invoke();
    if (
      !aiRes.ok &&
      aiRes.error?.code === 'network_error' &&
      !signal?.aborted &&
      fetchFn === fetch &&
      hooks?.ensureLoopbackOllama &&
      isLoopbackEndpoint(settings.localOllamaUrl)
    ) {
      const ensured = await hooks.ensureLoopbackOllama(settings.localOllamaUrl, fetchFn);
      if (ensured.ok) {
        aiRes = await invoke();
      }
    }
    if (!aiRes.ok && aiRes.error?.code === 'malformed_response') {
      const localFallback = runLocalBasicCheck(text, normalizeLanguageToolCode(language));
      if (localFallback.ok) {
        return {
          ...localFallback,
          issues: localFallback.issues.filter((i) => i.ruleId !== 'LOCAL_FUZZY_SPELLING'),
          warnings: [
            `Local AI (${model}) returned unparseable output; showing deterministic checks instead. Try qwen2.5:3b in Settings for reliable AI analysis.`,
            ...(localFallback.warnings ?? []),
          ],
        };
      }
    }
    return aiRes;
  },

  'gemini-check': ({ text, language, mode, settings, fetchFn, signal }) =>
    runGeminiCheck({
      model: settings.geminiCheckModel,
      apiKey: settings.geminiCheckApiKey,
      text,
      language,
      mode,
      fetchFn,
      signal,
    }),

  'claude-check': ({ text, language, mode, settings, fetchFn, signal }) =>
    runClaudeCheck({
      model: settings.claudeCheckModel,
      apiKey: settings.claudeCheckApiKey,
      text,
      language,
      mode,
      fetchFn,
      signal,
    }),

  'groq-check': ({ text, language, mode, settings, fetchFn, signal }) => {
    const model = settings.groqCheckModel.trim() || 'openai/gpt-oss-20b';
    return runOpenAICheck({
      baseUrl: 'https://api.groq.com/openai/v1',
      model: settings.groqCheckModel,
      apiKey: settings.groqCheckApiKey,
      text,
      language,
      mode,
      fetchFn,
      signal,
      providerId: 'groq-check',
      providerLabel: `Groq AI (${model})`,
    });
  },

  'openrouter-check': ({ text, language, mode, settings, fetchFn, signal }) => {
    const model = settings.openRouterCheckModel.trim() || 'openrouter/free';
    return runOpenAICheck({
      baseUrl: 'https://openrouter.ai/api/v1',
      model: settings.openRouterCheckModel,
      apiKey: settings.openRouterCheckApiKey,
      text,
      language,
      mode,
      fetchFn,
      signal,
      providerId: 'openrouter-check',
      providerLabel: `OpenRouter AI (${model})`,
    });
  },

  'openai-check': ({ text, language, mode, settings, fetchFn, signal }) =>
    runOpenAICheck({
      baseUrl: settings.openAiCheckUrl,
      model: settings.openAiCheckModel,
      apiKey: settings.openAiCheckApiKey,
      text,
      language,
      mode,
      fetchFn,
      signal,
    }),
};

interface TranslateAdapterArgs {
  text: string;
  sourceLang: string;
  targetLang: string;
  settings: AppSettings;
  fetchFn: typeof fetch;
  hooks?: ProviderDispatcherHooks;
}

type TranslateAdapter = (args: TranslateAdapterArgs) => Promise<TranslateResponse>;

const TRANSLATE_ADAPTERS: Record<TranslateProviderId, TranslateAdapter> = {
  disabled: async ({ sourceLang, targetLang }) => ({
    ok: false,
    providerId: 'disabled',
    providerLabel: 'Translation Disabled',
    isExternal: false,
    sourceLang,
    targetLang,
    error: {
      code: 'not_configured',
      message: 'Translation is currently disabled in Settings.',
      actionHint:
        'Choose MyMemory Public API, LibreTranslate, DeepL, or an OpenAI-compatible provider in Settings.',
    },
  }),

  'local-ollama-translate': async ({ text, sourceLang, targetLang, settings, fetchFn, hooks }) => {
    const model = settings.localOllamaModel.trim() || 'qwen2.5:3b';
    const invoke = () =>
      runOpenAITranslate({
        baseUrl: settings.localOllamaUrl,
        model,
        apiKey: '',
        text,
        sourceLang,
        targetLang,
        fetchFn,
        timeoutMs: 180_000,
        providerId: 'local-ollama-translate',
        providerLabel: `Local AI (${model})`,
      });

    let res = await invoke();
    if (
      !res.ok &&
      res.error?.code === 'network_error' &&
      fetchFn === fetch &&
      hooks?.ensureLoopbackOllama &&
      isLoopbackEndpoint(settings.localOllamaUrl)
    ) {
      const ensured = await hooks.ensureLoopbackOllama(settings.localOllamaUrl, fetchFn);
      if (ensured.ok) {
        res = await invoke();
      }
    }
    return res;
  },

  'mymemory-public': ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runMyMemoryTranslate({
      text,
      sourceLang,
      targetLang,
      contactEmail: settings.myMemoryEmail,
      fetchFn,
    }),

  libretranslate: ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runLibreTranslate({
      baseUrl: settings.libreTranslateUrl,
      apiKey: settings.libreTranslateApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
    }),

  deepl: ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runDeepLTranslate({
      mode: settings.deepLMode,
      apiKey: settings.deepLApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
    }),

  'gemini-translate': ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runGeminiTranslate({
      model: settings.geminiCheckModel,
      apiKey: settings.geminiCheckApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
    }),

  'claude-translate': ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runClaudeTranslate({
      model: settings.claudeCheckModel,
      apiKey: settings.claudeCheckApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
    }),

  'groq-translate': ({ text, sourceLang, targetLang, settings, fetchFn }) => {
    const model = settings.groqCheckModel.trim() || 'openai/gpt-oss-20b';
    return runOpenAITranslate({
      baseUrl: 'https://api.groq.com/openai/v1',
      model,
      apiKey: settings.groqCheckApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
      providerId: 'groq-translate',
      providerLabel: `Groq AI (${model})`,
    });
  },

  'openrouter-translate': ({ text, sourceLang, targetLang, settings, fetchFn }) => {
    const model = settings.openRouterCheckModel.trim() || 'openrouter/free';
    return runOpenAITranslate({
      baseUrl: 'https://openrouter.ai/api/v1',
      model,
      apiKey: settings.openRouterCheckApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
      providerId: 'openrouter-translate',
      providerLabel: `OpenRouter AI (${model})`,
    });
  },

  'openai-translate': ({ text, sourceLang, targetLang, settings, fetchFn }) =>
    runOpenAITranslate({
      baseUrl: settings.openAiTranslateUrl,
      model: settings.openAiTranslateModel,
      apiKey: settings.openAiTranslateApiKey,
      text,
      sourceLang,
      targetLang,
      fetchFn,
    }),
};

type ConnectionTester = (
  settings: AppSettings,
  fetchFn: typeof fetch,
  hooks?: ProviderDispatcherHooks,
) => Promise<ConnectionTestResult>;

const CHECK_CONNECTION_TESTS: Record<CheckProviderId, ConnectionTester> = {
  'local-basic': async () => ({
    ok: true,
    providerLabel: 'Built-in Local Basic Checker (Offline)',
    latencyMs: 0,
    message: 'Ready offline (no network connection required).',
    code: 'ready_offline',
  }),
  'local-ollama': async (settings, fetchFn, hooks) => {
    if (hooks?.ensureLoopbackOllama && isLoopbackEndpoint(settings.localOllamaUrl)) {
      await hooks.ensureLoopbackOllama(settings.localOllamaUrl, fetchFn);
    }
    return testOpenAIConnection(settings.localOllamaUrl, '', fetchFn);
  },
  'languagetool-public': (_settings, fetchFn) =>
    testLanguageToolConnection(LANGUAGETOOL_PUBLIC_URL, fetchFn),
  'languagetool-custom': (settings, fetchFn) =>
    testLanguageToolConnection(settings.languageToolCustomUrl, fetchFn),
  'gemini-check': (settings, fetchFn) =>
    testGeminiConnection(settings.geminiCheckModel, settings.geminiCheckApiKey, fetchFn),
  'claude-check': (settings, fetchFn) =>
    testClaudeConnection(settings.claudeCheckApiKey, fetchFn),
  'groq-check': (settings, fetchFn) =>
    testOpenAIConnection('https://api.groq.com/openai/v1', settings.groqCheckApiKey, fetchFn),
  'openrouter-check': (settings, fetchFn) =>
    testOpenAIConnection('https://openrouter.ai/api/v1', settings.openRouterCheckApiKey, fetchFn),
  'openai-check': (settings, fetchFn) =>
    testOpenAIConnection(settings.openAiCheckUrl, settings.openAiCheckApiKey, fetchFn),
};

const TRANSLATE_CONNECTION_TESTS: Record<TranslateProviderId, ConnectionTester> = {
  disabled: async () => ({
    ok: false,
    providerLabel: 'Translation Disabled',
    message: 'Select a translation provider first.',
    code: 'provider_disabled',
  }),
  'local-ollama-translate': async (settings, fetchFn, hooks) => {
    if (hooks?.ensureLoopbackOllama && isLoopbackEndpoint(settings.localOllamaUrl)) {
      await hooks.ensureLoopbackOllama(settings.localOllamaUrl, fetchFn);
    }
    return testOpenAIConnection(settings.localOllamaUrl, '', fetchFn);
  },
  'mymemory-public': (settings, fetchFn) =>
    testMyMemoryConnection(settings.myMemoryEmail, fetchFn),
  libretranslate: (settings, fetchFn) =>
    testLibreTranslateConnection(settings.libreTranslateUrl, fetchFn),
  deepl: (settings, fetchFn) =>
    testDeepLConnection(settings.deepLMode, settings.deepLApiKey, fetchFn),
  'gemini-translate': (settings, fetchFn) =>
    testGeminiConnection(settings.geminiCheckModel, settings.geminiCheckApiKey, fetchFn),
  'claude-translate': (settings, fetchFn) =>
    testClaudeConnection(settings.claudeCheckApiKey, fetchFn),
  'groq-translate': (settings, fetchFn) =>
    testOpenAIConnection('https://api.groq.com/openai/v1', settings.groqCheckApiKey, fetchFn),
  'openrouter-translate': (settings, fetchFn) =>
    testOpenAIConnection('https://openrouter.ai/api/v1', settings.openRouterCheckApiKey, fetchFn),
  'openai-translate': (settings, fetchFn) =>
    testOpenAIConnection(settings.openAiTranslateUrl, settings.openAiTranslateApiKey, fetchFn),
};

/**
 * Creates a runtime-agnostic provider dispatcher shared between the Electron
 * main process and Android/WebView runtimes.
 */
export function createProviderDispatcher(hooks?: ProviderDispatcherHooks) {
  async function dispatchCheckText(
    text: string,
    language: string,
    settings: AppSettings,
    fetchFn: typeof fetch = fetch,
    signal?: AbortSignal,
    mode?: CheckMode,
  ): Promise<CheckTextResponse> {
    const desc = getCheckProvider(settings.checkProvider);

    if (
      desc.hebrewLocalFallback &&
      (language === 'he' || language === 'he-IL' || (language === 'auto' && /[\u0590-\u05FF]/.test(text)))
    ) {
      return runLocalBasicCheck(text, language);
    }

    if (desc.requiresLocalOllama) {
      if (settings.offlineOnly && isProviderExternal(settings.localOllamaUrl)) {
        return {
          ok: false,
          providerId: 'local-ollama',
          providerLabel: 'External Checking Disabled',
          isExternal: true,
          issues: [],
          error: {
            code: 'offline_mode',
            message: 'Offline-Only Mode blocks non-local Ollama URLs.',
            actionHint: 'Use http://localhost:11434/v1 for on-device inference or disable Offline-Only Mode.',
          },
        };
      }
    } else if (!desc.alwaysLocal && settings.offlineOnly) {
      return {
        ok: false,
        providerId: settings.checkProvider,
        providerLabel: 'External Checking Disabled',
        isExternal: false,
        issues: [],
        error: {
          code: 'offline_mode',
          message: 'Offline-Only Mode is enabled, so external checking services are blocked.',
          actionHint:
            'Switch to the Built-in Local Basic Checker or turn off Offline-Only Mode in Settings.',
        },
      };
    }

    const res = await CHECK_ADAPTERS[desc.id]({
      text,
      language,
      mode,
      settings,
      fetchFn,
      signal,
      hooks,
    });
    if (desc.mergeDeterministicLocal && res.ok) {
      return mergeWithDeterministicLocalChecks(text, language, res, desc.preferLocalFirst);
    }
    return res;
  }

  async function dispatchTranslateText(
    text: string,
    sourceLang: string,
    targetLang: string,
    settings: AppSettings,
    fetchFn: typeof fetch = fetch,
  ): Promise<TranslateResponse> {
    const desc = getTranslateProvider(settings.translateProvider);

    if (desc.id === 'disabled') {
      return TRANSLATE_ADAPTERS.disabled({ text, sourceLang, targetLang, settings, fetchFn });
    }

    if (desc.requiresLocalOllama) {
      if (settings.offlineOnly && isProviderExternal(settings.localOllamaUrl)) {
        return {
          ok: false,
          providerId: 'local-ollama-translate',
          providerLabel: 'External Translation Disabled',
          isExternal: true,
          sourceLang,
          targetLang,
          error: {
            code: 'offline_mode',
            message: 'Offline-Only Mode blocks non-local Ollama URLs.',
            actionHint: 'Use http://localhost:11434/v1 for on-device translation.',
          },
        };
      }
    } else if (!desc.alwaysLocal && settings.offlineOnly) {
      return {
        ok: false,
        providerId: settings.translateProvider,
        providerLabel: 'External Translation Disabled',
        isExternal: false,
        sourceLang,
        targetLang,
        error: {
          code: 'offline_mode',
          message: 'Offline-Only Mode is enabled, so outbound translation requests are blocked.',
          actionHint: 'Disable Offline-Only Mode in Settings to use a translation service.',
        },
      };
    }

    return TRANSLATE_ADAPTERS[desc.id]({ text, sourceLang, targetLang, settings, fetchFn, hooks });
  }

  async function dispatchListCheckLanguages(
    settings: AppSettings,
    fetchFn: typeof fetch = fetch,
  ): Promise<LanguageOption[]> {
    if (settings.checkProvider === 'local-basic') {
      return [
        { code: 'auto', name: 'Auto-detect (English)' },
        { code: 'en-US', name: 'English (US)' },
        { code: 'en-GB', name: 'English (UK)' },
        { code: 'en-CA', name: 'English (Canada)' },
        { code: 'en-AU', name: 'English (Australia)' },
      ];
    }

    if (settings.offlineOnly) {
      return DEFAULT_CHECK_LANGUAGES;
    }

    if (settings.checkProvider === 'languagetool-public') {
      const live = await fetchLanguageToolLanguages(LANGUAGETOOL_PUBLIC_URL, fetchFn);
      return live.length > 0 ? live : DEFAULT_CHECK_LANGUAGES;
    }

    if (settings.checkProvider === 'languagetool-custom' && settings.languageToolCustomUrl.trim()) {
      const live = await fetchLanguageToolLanguages(settings.languageToolCustomUrl, fetchFn);
      return live.length > 0 ? live : DEFAULT_CHECK_LANGUAGES;
    }

    return DEFAULT_CHECK_LANGUAGES;
  }

  async function dispatchTestConnection(
    target: 'check' | 'translate',
    settings: AppSettings,
    fetchFn: typeof fetch = fetch,
  ): Promise<ConnectionTestResult> {
    if (target === 'check') {
      const desc = getCheckProvider(settings.checkProvider);
      if (desc.requiresLocalOllama && settings.offlineOnly && isProviderExternal(settings.localOllamaUrl)) {
        return {
          ok: false,
          providerLabel: 'Offline-Only Mode',
          message: 'Offline-Only Mode only allows loopback URLs like http://localhost:11434/v1.',
          code: 'offline_loopback_only',
        };
      }
      if (!desc.alwaysLocal && !desc.requiresLocalOllama && settings.offlineOnly) {
        return {
          ok: false,
          providerLabel: 'Offline-Only Mode',
          message: 'Disable Offline-Only Mode to test external network endpoints.',
          code: 'offline_blocked',
        };
      }
      return CHECK_CONNECTION_TESTS[desc.id](settings, fetchFn, hooks);
    }

    const desc = getTranslateProvider(settings.translateProvider);
    if (desc.requiresLocalOllama && settings.offlineOnly && isProviderExternal(settings.localOllamaUrl)) {
      return {
        ok: false,
        providerLabel: 'Offline-Only Mode',
        message: 'Offline-Only Mode only allows loopback URLs like http://localhost:11434/v1.',
        code: 'offline_loopback_only',
      };
    }
    if (!desc.alwaysLocal && !desc.requiresLocalOllama && settings.offlineOnly) {
      return {
        ok: false,
        providerLabel: 'Offline-Only Mode',
        message: 'Disable Offline-Only Mode to test external network endpoints.',
        code: 'offline_blocked',
      };
    }
    return TRANSLATE_CONNECTION_TESTS[desc.id](settings, fetchFn, hooks);
  }

  return {
    dispatchCheckText,
    dispatchTranslateText,
    dispatchListCheckLanguages,
    dispatchTestConnection,
  };
}
