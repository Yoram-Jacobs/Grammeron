import type { UiLanguageCode } from './i18n';

export type IssueCategory = 'spelling' | 'grammar' | 'punctuation' | 'style' | 'synonym';

export type IssueStatus = 'open' | 'accepted' | 'dismissed' | 'stale';

export interface CheckIssue {
  id: string;
  category: IssueCategory;
  ruleId: string;
  ruleDescription: string;
  message: string;
  shortMessage?: string;
  offset: number;
  length: number;
  originalText: string;
  replacements: string[];
  contextText?: string;
  status: IssueStatus;
  appliedReplacement?: string;
}

export type CheckProviderId =
  | 'languagetool-public'
  | 'local-basic'
  | 'languagetool-custom'
  | 'local-ollama'
  | 'gemini-check'
  | 'claude-check'
  | 'groq-check'
  | 'openrouter-check'
  | 'openai-check';

export type TranslateProviderId =
  | 'mymemory-public'
  | 'libretranslate'
  | 'deepl'
  | 'local-ollama-translate'
  | 'gemini-translate'
  | 'claude-translate'
  | 'groq-translate'
  | 'openrouter-translate'
  | 'openai-translate'
  | 'disabled';

export type ProviderErrorCode =
  | 'empty_text'
  | 'offline_mode'
  | 'not_configured'
  | 'unsupported_language'
  | 'network_error'
  | 'rate_limited'
  | 'auth_error'
  | 'malformed_response'
  | 'provider_error'
  | 'validation_error';

export interface ProviderError {
  code: ProviderErrorCode;
  message: string;
  actionHint?: string;
}

export interface AppSettings {
  offlineOnly: boolean;
  checkProvider: CheckProviderId;
  checkLanguage: string;
  languageToolCustomUrl: string;
  languageToolUsername: string;
  languageToolApiKey: string;
  openAiCheckUrl: string;
  openAiCheckModel: string;
  openAiCheckApiKey: string;
  geminiCheckModel: string;
  geminiCheckApiKey: string;
  claudeCheckModel: string;
  claudeCheckApiKey: string;
  groqCheckModel: string;
  groqCheckApiKey: string;
  openRouterCheckModel: string;
  openRouterCheckApiKey: string;
  localOllamaUrl: string;
  localOllamaModel: string;
  translateProvider: TranslateProviderId;
  translateSourceLang: string;
  translateTargetLang: string;
  myMemoryEmail: string;
  libreTranslateUrl: string;
  libreTranslateApiKey: string;
  deepLMode: 'free' | 'pro';
  deepLApiKey: string;
  openAiTranslateUrl: string;
  openAiTranslateModel: string;
  openAiTranslateApiKey: string;
  editorFontSize: 'small' | 'medium' | 'large';
  ttsRate: number;
  persistKeysLocally: boolean;
  uiLanguage: UiLanguageCode;
}

export const DEFAULT_SETTINGS: AppSettings = {
  offlineOnly: false,
  checkProvider: 'languagetool-public',
  checkLanguage: 'en-US',
  languageToolCustomUrl: '',
  languageToolUsername: '',
  languageToolApiKey: '',
  openAiCheckUrl: 'https://api.openai.com/v1',
  openAiCheckModel: 'gpt-6-luna',
  openAiCheckApiKey: '',
  geminiCheckModel: 'gemini-3.8-flash',
  geminiCheckApiKey: '',
  claudeCheckModel: 'claude-haiku-5-5',
  claudeCheckApiKey: '',
  groqCheckModel: 'openai/gpt-oss-20b',
  groqCheckApiKey: '',
  openRouterCheckModel: 'openrouter/free',
  openRouterCheckApiKey: '',
  localOllamaUrl: 'http://localhost:11434/v1',
  localOllamaModel: 'qwen2.5:3b',
  translateProvider: 'mymemory-public',
  translateSourceLang: 'en',
  translateTargetLang: 'es',
  myMemoryEmail: '',
  libreTranslateUrl: '',
  libreTranslateApiKey: '',
  deepLMode: 'free',
  deepLApiKey: '',
  openAiTranslateUrl: 'https://api.openai.com/v1',
  openAiTranslateModel: 'gpt-6-luna',
  openAiTranslateApiKey: '',
  editorFontSize: 'medium',
  ttsRate: 1,
  persistKeysLocally: true,
  uiLanguage: 'en',
};

export interface LanguageOption {
  code: string;
  name: string;
}

export type CheckMode = 'standard' | 'improve-phrasing';

export interface CheckTextRequest {
  text: string;
  language: string;
  mode?: CheckMode;
  settings?: AppSettings;
}

export interface CheckTextResponse {
  ok: boolean;
  providerId: CheckProviderId;
  providerLabel: string;
  isExternal: boolean;
  detectedLanguage?: {
    code: string;
    name: string;
    confidence?: number;
  };
  issues: CheckIssue[];
  warnings?: string[];
  error?: ProviderError;
}

export interface TranslateRequest {
  text: string;
  sourceLang: string;
  targetLang: string;
  settings?: AppSettings;
}

export interface TranslateResponse {
  ok: boolean;
  providerId: TranslateProviderId;
  providerLabel: string;
  isExternal: boolean;
  sourceLang: string;
  targetLang: string;
  detectedSourceLang?: string;
  translatedText?: string;
  alternatives?: string[];
  attribution?: string;
  error?: ProviderError;
}

export type ConnectionTestCode =
  | 'connected'
  | 'ready_offline'
  | 'missing_api_key'
  | 'auth_rejected'
  | 'model_not_found'
  | 'http_error'
  | 'offline_blocked'
  | 'offline_loopback_only'
  | 'provider_disabled'
  | 'invalid_url'
  | 'connection_failed'
  | 'desktop_only';

export interface ConnectionTestResult {
  ok: boolean;
  providerLabel: string;
  latencyMs?: number;
  message: string;
  details?: string;
  code?: ConnectionTestCode;
  httpStatus?: number;
}

export interface ProviderMetadata {
  id: string;
  label: string;
  isExternal: boolean;
  requiresKey: boolean;
  requiresEndpoint: boolean;
  privacyNotice: string;
}

export interface OllamaStatus {
  installed: boolean;
  running: boolean;
  models: string[];
}

export interface OllamaPullProgress {
  model: string;
  status: string;
  percent?: number;
}

export interface TranscribeAudioRequest {
  audioBase64?: string;
  mimeType?: string;
  pcm16k?: number[];
  language: string;
  settings?: AppSettings;
}

export interface TranscribeAudioResponse {
  ok: boolean;
  text?: string;
  providerLabel: string;
  error?: ProviderError;
}

export interface SynthesizeSpeechRequest {
  text: string;
  language: string;
  settings?: AppSettings;
}

export interface SynthesizeSpeechResponse {
  ok: boolean;
  providerLabel: string;
  audioBase64?: string;
  mimeType?: string;
  sampleRate?: number;
  error?: ProviderError;
}
