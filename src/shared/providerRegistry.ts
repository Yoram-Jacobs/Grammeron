import type { UiStrings } from './i18n';
import type { AppSettings, CheckProviderId, TranslateProviderId } from './types';

export type SettingsStringField = {
  [K in keyof AppSettings]: string extends AppSettings[K] ? K : never;
}[keyof AppSettings];

export interface ProviderKeyHelp {
  hintKey: keyof UiStrings;
  linkLabel: string;
  linkUrl: string;
}

export interface ProviderFieldConfig {
  urlField?: SettingsStringField;
  urlPlaceholder?: string;
  modelField?: SettingsStringField;
  modelPlaceholder?: string;
  modelLabelPrefix?: string;
  apiKeyField?: SettingsStringField;
  apiKeyPlaceholder?: string;
  apiKeyLabelPrefix?: string;
  apiKeyOptional?: boolean;
  sharedWithChecker?: boolean;
  keyHelp?: ProviderKeyHelp;
}

export interface CheckProviderDescriptor {
  id: CheckProviderId;
  labelKey: keyof UiStrings;
  shortLabel: string;
  alwaysLocal: boolean;
  requiresLocalOllama?: boolean;
  hebrewLocalFallback?: boolean;
  mergeDeterministicLocal: boolean;
  preferLocalFirst: boolean;
  defaultBaseUrl?: string;
  defaultModel?: string;
  noticeKey?: keyof UiStrings;
  customPanel?: 'ollama' | 'languagetool-custom';
  fields?: ProviderFieldConfig;
}

export interface TranslateProviderDescriptor {
  id: TranslateProviderId;
  labelKey: keyof UiStrings;
  shortLabel: string;
  alwaysLocal: boolean;
  requiresLocalOllama?: boolean;
  supportsAutoDetect: boolean;
  defaultBaseUrl?: string;
  defaultModel?: string;
  noticeKey?: keyof UiStrings;
  customPanel?: 'mymemory' | 'libretranslate' | 'deepl' | 'ollama';
  fields?: ProviderFieldConfig;
}

export const CHECK_PROVIDER_REGISTRY: readonly CheckProviderDescriptor[] = [
  {
    id: 'languagetool-public',
    labelKey: 'optLangToolPublic',
    shortLabel: 'LanguageTool Public API',
    alwaysLocal: false,
    hebrewLocalFallback: true,
    mergeDeterministicLocal: true,
    preferLocalFirst: false,
    defaultBaseUrl: 'https://api.languagetool.org/v2',
    noticeKey: 'langToolPublicNotice',
  },
  {
    id: 'local-basic',
    labelKey: 'optLocalBasic',
    shortLabel: 'Built-in Local Checker',
    alwaysLocal: true,
    mergeDeterministicLocal: false,
    preferLocalFirst: true,
    noticeKey: 'localBasicNotice',
  },
  {
    id: 'languagetool-custom',
    labelKey: 'optLangToolCustom',
    shortLabel: 'Custom LanguageTool',
    alwaysLocal: false,
    mergeDeterministicLocal: false,
    preferLocalFirst: false,
    customPanel: 'languagetool-custom',
    fields: {
      urlField: 'languageToolCustomUrl',
      apiKeyField: 'languageToolApiKey',
    },
  },
  {
    id: 'local-ollama',
    labelKey: 'optLocalOllama',
    shortLabel: 'Local AI (Ollama)',
    alwaysLocal: false,
    requiresLocalOllama: true,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    defaultModel: 'qwen2.5:3b',
    customPanel: 'ollama',
    fields: {
      urlField: 'localOllamaUrl',
      modelField: 'localOllamaModel',
    },
  },
  {
    id: 'gemini-check',
    labelKey: 'optGeminiCheck',
    shortLabel: 'Google Gemini AI',
    alwaysLocal: false,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    defaultModel: 'gemini-2.5-flash',
    fields: {
      modelField: 'geminiCheckModel',
      modelPlaceholder: 'gemini-2.5-flash',
      modelLabelPrefix: 'Gemini',
      apiKeyField: 'geminiCheckApiKey',
      apiKeyPlaceholder: 'AIza...',
      apiKeyLabelPrefix: 'Gemini',
      keyHelp: {
        hintKey: 'geminiKeyHint',
        linkLabel: 'Google AI Studio',
        linkUrl: 'https://aistudio.google.com/apikey',
      },
    },
  },
  {
    id: 'claude-check',
    labelKey: 'optClaudeCheck',
    shortLabel: 'Anthropic Claude',
    alwaysLocal: false,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    defaultModel: 'claude-3-5-haiku-latest',
    fields: {
      modelField: 'claudeCheckModel',
      modelPlaceholder: 'claude-3-5-haiku-latest',
      modelLabelPrefix: 'Claude',
      apiKeyField: 'claudeCheckApiKey',
      apiKeyPlaceholder: 'sk-ant-...',
      apiKeyLabelPrefix: 'Anthropic',
      keyHelp: {
        hintKey: 'claudeKeyHint',
        linkLabel: 'Anthropic Console',
        linkUrl: 'https://console.anthropic.com/settings/keys',
      },
    },
  },
  {
    id: 'groq-check',
    labelKey: 'optGroqCheck',
    shortLabel: 'Groq AI',
    alwaysLocal: false,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    fields: {
      modelField: 'groqCheckModel',
      modelPlaceholder: 'llama-3.3-70b-versatile',
      modelLabelPrefix: 'Groq',
      apiKeyField: 'groqCheckApiKey',
      apiKeyPlaceholder: 'gsk_...',
      apiKeyLabelPrefix: 'Groq',
      keyHelp: {
        hintKey: 'groqKeyHint',
        linkLabel: 'Groq Console',
        linkUrl: 'https://console.groq.com/keys',
      },
    },
  },
  {
    id: 'openrouter-check',
    labelKey: 'optOpenRouterCheck',
    shortLabel: 'OpenRouter AI',
    alwaysLocal: false,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    noticeKey: 'openRouterDesc',
    fields: {
      modelField: 'openRouterCheckModel',
      modelPlaceholder: 'openrouter/free',
      modelLabelPrefix: 'OpenRouter',
      apiKeyField: 'openRouterCheckApiKey',
      apiKeyPlaceholder: 'sk-or-...',
      apiKeyLabelPrefix: 'OpenRouter',
      keyHelp: {
        hintKey: 'openRouterKeyHint',
        linkLabel: 'OpenRouter Keys',
        linkUrl: 'https://openrouter.ai/keys',
      },
    },
  },
  {
    id: 'openai-check',
    labelKey: 'optOpenAiCompatible',
    shortLabel: 'OpenAI-Compatible AI',
    alwaysLocal: false,
    mergeDeterministicLocal: true,
    preferLocalFirst: true,
    fields: {
      urlField: 'openAiCheckUrl',
      urlPlaceholder: 'https://api.openai.com/v1',
      modelField: 'openAiCheckModel',
      modelPlaceholder: 'gpt-4o-mini',
      apiKeyField: 'openAiCheckApiKey',
      apiKeyOptional: true,
      keyHelp: {
        hintKey: 'openaiKeyHint',
        linkLabel: 'OpenAI API Keys',
        linkUrl: 'https://platform.openai.com/api-keys',
      },
    },
  },
];

export const TRANSLATE_PROVIDER_REGISTRY: readonly TranslateProviderDescriptor[] = [
  {
    id: 'mymemory-public',
    labelKey: 'optMyMemory',
    shortLabel: 'MyMemory Public API',
    alwaysLocal: false,
    supportsAutoDetect: false,
    customPanel: 'mymemory',
  },
  {
    id: 'libretranslate',
    labelKey: 'optLibreTranslate',
    shortLabel: 'LibreTranslate',
    alwaysLocal: false,
    supportsAutoDetect: true,
    customPanel: 'libretranslate',
    fields: {
      urlField: 'libreTranslateUrl',
      apiKeyField: 'libreTranslateApiKey',
    },
  },
  {
    id: 'deepl',
    labelKey: 'optDeepL',
    shortLabel: 'DeepL API',
    alwaysLocal: false,
    supportsAutoDetect: true,
    customPanel: 'deepl',
    fields: {
      apiKeyField: 'deepLApiKey',
    },
  },
  {
    id: 'local-ollama-translate',
    labelKey: 'optLocalOllama',
    shortLabel: 'Local AI (Ollama)',
    alwaysLocal: false,
    requiresLocalOllama: true,
    supportsAutoDetect: true,
    defaultModel: 'qwen2.5:3b',
    noticeKey: 'ollamaTranslateNotice',
    customPanel: 'ollama',
    fields: {
      urlField: 'localOllamaUrl',
      modelField: 'localOllamaModel',
    },
  },
  {
    id: 'gemini-translate',
    labelKey: 'optGeminiTranslate',
    shortLabel: 'Google Gemini AI',
    alwaysLocal: false,
    supportsAutoDetect: true,
    fields: {
      modelField: 'geminiCheckModel',
      modelLabelPrefix: 'Gemini',
      apiKeyField: 'geminiCheckApiKey',
      apiKeyPlaceholder: 'AIza...',
      apiKeyLabelPrefix: 'Gemini',
      sharedWithChecker: true,
    },
  },
  {
    id: 'claude-translate',
    labelKey: 'optClaudeTranslate',
    shortLabel: 'Anthropic Claude',
    alwaysLocal: false,
    supportsAutoDetect: true,
    fields: {
      modelField: 'claudeCheckModel',
      modelLabelPrefix: 'Claude',
      apiKeyField: 'claudeCheckApiKey',
      apiKeyPlaceholder: 'sk-ant-...',
      apiKeyLabelPrefix: 'Anthropic',
      sharedWithChecker: true,
    },
  },
  {
    id: 'groq-translate',
    labelKey: 'optGroqTranslate',
    shortLabel: 'Groq AI',
    alwaysLocal: false,
    supportsAutoDetect: true,
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    fields: {
      modelField: 'groqCheckModel',
      modelLabelPrefix: 'Groq',
      apiKeyField: 'groqCheckApiKey',
      apiKeyPlaceholder: 'gsk_...',
      apiKeyLabelPrefix: 'Groq',
      sharedWithChecker: true,
    },
  },
  {
    id: 'openrouter-translate',
    labelKey: 'optOpenRouterTranslate',
    shortLabel: 'OpenRouter AI',
    alwaysLocal: false,
    supportsAutoDetect: true,
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openrouter/free',
    fields: {
      modelField: 'openRouterCheckModel',
      modelLabelPrefix: 'OpenRouter',
      apiKeyField: 'openRouterCheckApiKey',
      apiKeyPlaceholder: 'sk-or-...',
      apiKeyLabelPrefix: 'OpenRouter',
      sharedWithChecker: true,
    },
  },
  {
    id: 'openai-translate',
    labelKey: 'optOpenAiCompatible',
    shortLabel: 'OpenAI-Compatible AI',
    alwaysLocal: false,
    supportsAutoDetect: true,
    fields: {
      urlField: 'openAiTranslateUrl',
      urlPlaceholder: 'https://api.openai.com/v1',
      modelField: 'openAiTranslateModel',
      modelPlaceholder: 'gpt-4o-mini',
      apiKeyField: 'openAiTranslateApiKey',
      apiKeyOptional: true,
    },
  },
  {
    id: 'disabled',
    labelKey: 'optDisabledTranslate',
    shortLabel: 'Translation Disabled',
    alwaysLocal: true,
    supportsAutoDetect: false,
  },
];

const CHECK_MAP = new Map<CheckProviderId, CheckProviderDescriptor>(
  CHECK_PROVIDER_REGISTRY.map((d) => [d.id, d]),
);
const TRANSLATE_MAP = new Map<TranslateProviderId, TranslateProviderDescriptor>(
  TRANSLATE_PROVIDER_REGISTRY.map((d) => [d.id, d]),
);

export const CHECK_PROVIDER_IDS = new Set<CheckProviderId>(
  CHECK_PROVIDER_REGISTRY.map((d) => d.id),
);
export const TRANSLATE_PROVIDER_IDS = new Set<TranslateProviderId>(
  TRANSLATE_PROVIDER_REGISTRY.map((d) => d.id),
);

export function isValidCheckProviderId(id: unknown): id is CheckProviderId {
  return typeof id === 'string' && CHECK_PROVIDER_IDS.has(id as CheckProviderId);
}

export function isValidTranslateProviderId(id: unknown): id is TranslateProviderId {
  return typeof id === 'string' && TRANSLATE_PROVIDER_IDS.has(id as TranslateProviderId);
}

export function getCheckProvider(id: CheckProviderId): CheckProviderDescriptor {
  return CHECK_MAP.get(id) ?? CHECK_PROVIDER_REGISTRY[0];
}

export function getTranslateProvider(id: TranslateProviderId): TranslateProviderDescriptor {
  return TRANSLATE_MAP.get(id) ?? TRANSLATE_PROVIDER_REGISTRY[0];
}

/**
 * Returns every deduplicated secret field key declared across Check and Translate
 * provider descriptors, used by SettingsStore for OS-encrypted persistence.
 */
export function getSecretSettingsFields(): readonly SettingsStringField[] {
  const fields = new Set<SettingsStringField>();
  for (const desc of CHECK_PROVIDER_REGISTRY) {
    if (desc.fields?.apiKeyField) {
      fields.add(desc.fields.apiKeyField);
    }
  }
  for (const desc of TRANSLATE_PROVIDER_REGISTRY) {
    if (desc.fields?.apiKeyField) {
      fields.add(desc.fields.apiKeyField);
    }
  }
  return Array.from(fields);
}

export function isLoopbackEndpoint(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export function isProviderSelectionExternal(
  kind: 'check' | 'translate',
  settings: AppSettings,
): boolean {
  const desc =
    kind === 'check'
      ? getCheckProvider(settings.checkProvider)
      : getTranslateProvider(settings.translateProvider);
  if (desc.alwaysLocal) {
    return false;
  }
  if (desc.fields?.urlField) {
    return !isLoopbackEndpoint(settings[desc.fields.urlField]);
  }
  return true;
}

export type SttProviderMode = 'gemini' | 'groq' | 'openai' | 'local-whisper';
export type RequiredAudioFormat = 'encoded' | 'pcm16k' | 'both';

export interface SttCapability {
  provider: SttProviderMode;
  audioFormat: RequiredAudioFormat;
}

/**
 * Resolves the active speech-to-text backend and the audio encoding format it
 * requires, so both main-process STT routing and renderer audio capture agree.
 */
export function resolveSttCapability(settings: AppSettings): SttCapability {
  if (!settings.offlineOnly) {
    if (settings.checkProvider === 'gemini-check' && settings.geminiCheckApiKey.trim()) {
      return { provider: 'gemini', audioFormat: 'encoded' };
    }
    if (settings.checkProvider === 'groq-check' && settings.groqCheckApiKey.trim()) {
      return { provider: 'groq', audioFormat: 'encoded' };
    }
    if (settings.checkProvider === 'openai-check' && settings.openAiCheckApiKey.trim()) {
      return { provider: 'openai', audioFormat: 'encoded' };
    }
  }
  return { provider: 'local-whisper', audioFormat: 'pcm16k' };
}
