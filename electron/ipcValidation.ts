import { isValidUiLanguage } from '../src/shared/i18n';
import {
  isLoopbackEndpoint,
  isValidCheckProviderId,
  isValidTranslateProviderId,
  upgradeLegacyModelId,
} from '../src/shared/providerRegistry';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type CheckTextRequest,
  type SynthesizeSpeechRequest,
  type TranscribeAudioRequest,
  type TranslateRequest,
} from '../src/shared/types';

export const MAX_TEXT_LENGTH = 100_000;

export function validateHttpUrl(raw: string): { valid: boolean; normalized?: string; reason?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Endpoint URL is empty.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        reason: `Unsupported URL protocol "${parsed.protocol}". Only http:// and https:// are allowed.`,
      };
    }
    return { valid: true, normalized: parsed.toString().replace(/\/+$/, '') };
  } catch {
    return { valid: false, reason: 'Endpoint URL is not a valid URL.' };
  }
}

function asString(value: unknown, fallback: string, maxLen = 2048): string {
  if (typeof value !== 'string') return fallback;
  return value.slice(0, maxLen);
}

export function sanitizeSettings(input: unknown): AppSettings {
  if (!input || typeof input !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = input as Record<string, unknown>;

  const checkProvider = isValidCheckProviderId(obj.checkProvider)
    ? obj.checkProvider
    : DEFAULT_SETTINGS.checkProvider;

  const translateProvider = isValidTranslateProviderId(obj.translateProvider)
    ? obj.translateProvider
    : DEFAULT_SETTINGS.translateProvider;

  const deepLMode = obj.deepLMode === 'pro' ? 'pro' : 'free';
  const editorFontSize =
    obj.editorFontSize === 'small' || obj.editorFontSize === 'large'
      ? obj.editorFontSize
      : 'medium';

  return {
    offlineOnly: Boolean(obj.offlineOnly),
    checkProvider,
    checkLanguage: asString(obj.checkLanguage, DEFAULT_SETTINGS.checkLanguage, 32) || 'en-US',
    languageToolCustomUrl: asString(obj.languageToolCustomUrl, '', 512).trim(),
    languageToolUsername: asString(obj.languageToolUsername, '', 256).trim(),
    languageToolApiKey: asString(obj.languageToolApiKey, '', 512).trim(),
    openAiCheckUrl:
      asString(obj.openAiCheckUrl, DEFAULT_SETTINGS.openAiCheckUrl, 512).trim() ||
      DEFAULT_SETTINGS.openAiCheckUrl,
    openAiCheckModel: upgradeLegacyModelId(
      'openAiCheckModel',
      asString(obj.openAiCheckModel, DEFAULT_SETTINGS.openAiCheckModel, 128),
      DEFAULT_SETTINGS.openAiCheckModel,
    ),
    openAiCheckApiKey: asString(obj.openAiCheckApiKey, '', 512).trim(),
    geminiCheckModel: upgradeLegacyModelId(
      'geminiCheckModel',
      asString(obj.geminiCheckModel, DEFAULT_SETTINGS.geminiCheckModel, 128),
      DEFAULT_SETTINGS.geminiCheckModel,
    ),
    geminiCheckApiKey: asString(obj.geminiCheckApiKey, '', 512).trim(),
    claudeCheckModel: upgradeLegacyModelId(
      'claudeCheckModel',
      asString(obj.claudeCheckModel, DEFAULT_SETTINGS.claudeCheckModel, 128),
      DEFAULT_SETTINGS.claudeCheckModel,
    ),
    claudeCheckApiKey: asString(obj.claudeCheckApiKey, '', 512).trim(),
    groqCheckModel: upgradeLegacyModelId(
      'groqCheckModel',
      asString(obj.groqCheckModel, DEFAULT_SETTINGS.groqCheckModel, 128),
      DEFAULT_SETTINGS.groqCheckModel,
    ),
    groqCheckApiKey: asString(obj.groqCheckApiKey, '', 512).trim(),
    openRouterCheckModel: upgradeLegacyModelId(
      'openRouterCheckModel',
      asString(obj.openRouterCheckModel, DEFAULT_SETTINGS.openRouterCheckModel, 128),
      DEFAULT_SETTINGS.openRouterCheckModel,
    ),
    openRouterCheckApiKey: asString(obj.openRouterCheckApiKey, '', 512).trim(),
    localOllamaUrl:
      asString(obj.localOllamaUrl, DEFAULT_SETTINGS.localOllamaUrl, 512).trim() ||
      DEFAULT_SETTINGS.localOllamaUrl,
    localOllamaModel:
      asString(obj.localOllamaModel, DEFAULT_SETTINGS.localOllamaModel, 128).trim() ||
      DEFAULT_SETTINGS.localOllamaModel,
    translateProvider,
    translateSourceLang:
      asString(obj.translateSourceLang, DEFAULT_SETTINGS.translateSourceLang, 32) || 'en',
    translateTargetLang:
      asString(obj.translateTargetLang, DEFAULT_SETTINGS.translateTargetLang, 32) || 'es',
    myMemoryEmail: asString(obj.myMemoryEmail, '', 256).trim(),
    libreTranslateUrl: asString(obj.libreTranslateUrl, '', 512).trim(),
    libreTranslateApiKey: asString(obj.libreTranslateApiKey, '', 512).trim(),
    deepLMode,
    deepLApiKey: asString(obj.deepLApiKey, '', 512).trim(),
    openAiTranslateUrl:
      asString(obj.openAiTranslateUrl, DEFAULT_SETTINGS.openAiTranslateUrl, 512).trim() ||
      DEFAULT_SETTINGS.openAiTranslateUrl,
    openAiTranslateModel: upgradeLegacyModelId(
      'openAiTranslateModel',
      asString(obj.openAiTranslateModel, DEFAULT_SETTINGS.openAiTranslateModel, 128),
      DEFAULT_SETTINGS.openAiTranslateModel,
    ),
    openAiTranslateApiKey: asString(obj.openAiTranslateApiKey, '', 512).trim(),
    editorFontSize,
    ttsRate:
      typeof obj.ttsRate === 'number' && Number.isFinite(obj.ttsRate)
        ? Math.min(2, Math.max(0.5, Math.round(obj.ttsRate * 100) / 100))
        : DEFAULT_SETTINGS.ttsRate,
    persistKeysLocally: true,
    uiLanguage: isValidUiLanguage(obj.uiLanguage) ? obj.uiLanguage : DEFAULT_SETTINGS.uiLanguage,
  };
}

export function validateCheckTextRequest(
  payload: unknown,
): { ok: true; value: CheckTextRequest } | { ok: false; message: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Invalid check request payload.' };
  }
  const obj = payload as Record<string, unknown>;
  if (typeof obj.text !== 'string') {
    return { ok: false, message: 'Text must be a string.' };
  }
  if (obj.text.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      message: `Text exceeds maximum length of ${MAX_TEXT_LENGTH.toLocaleString()} characters.`,
    };
  }
  if (typeof obj.language !== 'string' || !obj.language.trim()) {
    return { ok: false, message: 'Language code must be a non-empty string.' };
  }
  const mode = obj.mode === 'improve-phrasing' ? 'improve-phrasing' : 'standard';
  return {
    ok: true,
    value: {
      text: obj.text,
      language: obj.language.trim().slice(0, 32),
      mode,
      settings: obj.settings ? sanitizeSettings(obj.settings) : undefined,
    },
  };
}

export function validateTranslateRequest(
  payload: unknown,
): { ok: true; value: TranslateRequest } | { ok: false; message: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Invalid translation request payload.' };
  }
  const obj = payload as Record<string, unknown>;
  if (typeof obj.text !== 'string') {
    return { ok: false, message: 'Source text must be a string.' };
  }
  if (obj.text.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      message: `Source text exceeds maximum length of ${MAX_TEXT_LENGTH.toLocaleString()} characters.`,
    };
  }
  if (typeof obj.sourceLang !== 'string' || !obj.sourceLang.trim()) {
    return { ok: false, message: 'Source language must be a non-empty string.' };
  }
  if (typeof obj.targetLang !== 'string' || !obj.targetLang.trim()) {
    return { ok: false, message: 'Target language must be a non-empty string.' };
  }
  return {
    ok: true,
    value: {
      text: obj.text,
      sourceLang: obj.sourceLang.trim().slice(0, 32),
      targetLang: obj.targetLang.trim().slice(0, 32),
      settings: obj.settings ? sanitizeSettings(obj.settings) : undefined,
    },
  };
}

export const ALLOWED_EXTERNAL_HOSTS = new Set([
  'aistudio.google.com',
  'console.anthropic.com',
  'console.groq.com',
  'openrouter.ai',
  'platform.openai.com',
  'ollama.com',
]);

export function validateExternalOpenUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function validateCopyText(rawText: unknown): string | null {
  if (typeof rawText !== 'string' || rawText.length === 0 || rawText.length > 200_000) {
    return null;
  }
  return rawText;
}

export function validateTestTarget(target: unknown): target is 'check' | 'translate' {
  return target === 'check' || target === 'translate';
}

export function validateTranscribeAudioRequest(
  payload: unknown,
): { ok: true; value: TranscribeAudioRequest } | { ok: false; message: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Invalid audio payload.' };
  }
  const obj = payload as Record<string, unknown>;
  const audioBase64 =
    typeof obj.audioBase64 === 'string' && obj.audioBase64.length <= 20_000_000
      ? obj.audioBase64
      : undefined;
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.slice(0, 64) : 'audio/webm';
  const pcm16k = Array.isArray(obj.pcm16k)
    ? obj.pcm16k
        .filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        .slice(0, 4_800_000)
    : undefined;
  const language = typeof obj.language === 'string' ? obj.language.slice(0, 32) : 'auto';
  return {
    ok: true,
    value: {
      audioBase64,
      mimeType,
      pcm16k,
      language,
      settings: obj.settings ? sanitizeSettings(obj.settings) : undefined,
    },
  };
}

export function validateSynthesizeSpeechRequest(
  payload: unknown,
): { ok: true; value: SynthesizeSpeechRequest } | { ok: false; message: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Invalid speech synthesis payload.' };
  }
  const obj = payload as Record<string, unknown>;
  const text = typeof obj.text === 'string' ? obj.text.trim() : '';
  if (!text) {
    return { ok: false, message: 'Text is required for speech synthesis.' };
  }
  if (text.length > 5_000) {
    return { ok: false, message: 'Text exceeds maximum length (5,000 characters) for cloud TTS.' };
  }
  const language = typeof obj.language === 'string' ? obj.language.slice(0, 32) : 'auto';
  return {
    ok: true,
    value: {
      text,
      language,
      settings: obj.settings ? sanitizeSettings(obj.settings) : undefined,
    },
  };
}

const OLLAMA_MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/;

export function validateOllamaModelName(rawModel: unknown): string | null {
  if (typeof rawModel !== 'string') return null;
  const trimmed = rawModel.trim();
  if (!trimmed || trimmed.includes('..') || !OLLAMA_MODEL_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function validateOllamaBaseUrl(rawUrl: unknown, offlineOnly: boolean): string | null {
  const candidate =
    typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : 'http://localhost:11434/v1';
  const check = validateHttpUrl(candidate);
  if (!check.valid || !check.normalized) {
    return null;
  }
  if (offlineOnly && !isLoopbackEndpoint(check.normalized)) {
    return null;
  }
  return check.normalized;
}
