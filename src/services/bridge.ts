import { Capacitor } from '@capacitor/core';
import {
  sanitizeSettings,
  validateCheckTextRequest,
  validateExternalOpenUrl,
  validateSynthesizeSpeechRequest,
  validateTestTarget,
  validateTranscribeAudioRequest,
  validateTranslateRequest,
} from '../../electron/ipcValidation';
import { dispatchCloudSynthesizeSpeech } from '../../electron/providers/cloudTts';
import { dispatchCloudTranscribeAudio } from '../../electron/providers/cloudStt';
import { createProviderDispatcher } from '../../electron/providers/dispatcher';
import { copyToClipboard } from '../utils/clipboard';
import { type GrammeronBridge } from '../shared/desktopContract';
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/types';

export type { GrammeronBridge };

declare global {
  interface Window {
    grammeron?: GrammeronBridge;
  }
}

const MOBILE_SETTINGS_STORAGE_KEY = 'grammeron.mobile.settings.v1';
const mobileDispatcher = createProviderDispatcher();

function readStoredSettings(): AppSettings {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(MOBILE_SETTINGS_STORAGE_KEY);
      if (raw) {
        return sanitizeSettings(JSON.parse(raw));
      }
    } catch {
      // Ignore malformed localStorage state and fall back cleanly.
    }
  }
  return { ...DEFAULT_SETTINGS };
}

function writeStoredSettings(next: AppSettings): AppSettings {
  const sanitized = sanitizeSettings(next);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(MOBILE_SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  }
  return sanitized;
}

export function createGrammeronBridge(): GrammeronBridge {
  if (typeof window !== 'undefined' && window.grammeron) {
    return window.grammeron;
  }

  let cachedSettings: AppSettings = readStoredSettings();
  let activeCheckController: AbortController | null = null;

  return {
    async checkText(request) {
      const validated = validateCheckTextRequest(request);
      if (!validated.ok) {
        return {
          ok: false,
          providerId: cachedSettings.checkProvider,
          providerLabel: 'Input Validation',
          isExternal: false,
          issues: [],
          error: { code: 'validation_error', message: validated.message },
        };
      }
      if (activeCheckController) {
        activeCheckController.abort();
      }
      const controller = new AbortController();
      activeCheckController = controller;
      try {
        const effective = validated.value.settings ?? cachedSettings;
        return await mobileDispatcher.dispatchCheckText(
          validated.value.text,
          validated.value.language,
          effective,
          fetch,
          controller.signal,
        );
      } finally {
        if (activeCheckController === controller) {
          activeCheckController = null;
        }
      }
    },

    async translateText(request) {
      const validated = validateTranslateRequest(request);
      if (!validated.ok) {
        return {
          ok: false,
          providerId: cachedSettings.translateProvider,
          providerLabel: 'Input Validation',
          isExternal: false,
          sourceLang: request.sourceLang,
          targetLang: request.targetLang,
          error: { code: 'validation_error', message: validated.message },
        };
      }
      const effective = validated.value.settings ?? cachedSettings;
      return mobileDispatcher.dispatchTranslateText(
        validated.value.text,
        validated.value.sourceLang,
        validated.value.targetLang,
        effective,
      );
    },

    async listCheckLanguages(settings) {
      const effective = settings ? sanitizeSettings(settings) : cachedSettings;
      return mobileDispatcher.dispatchListCheckLanguages(effective);
    },

    async getSettings() {
      cachedSettings = readStoredSettings();
      return { ...cachedSettings };
    },

    async saveSettings(settings) {
      cachedSettings = writeStoredSettings(settings);
      return { ...cachedSettings };
    },

    async testConnection(target, settings) {
      if (!validateTestTarget(target)) {
        return {
          ok: false,
          providerLabel: 'Validation',
          message: 'Invalid test target.',
        };
      }
      const effective = settings ? sanitizeSettings(settings) : cachedSettings;
      return mobileDispatcher.dispatchTestConnection(target, effective);
    },

    async copyText(text) {
      return copyToClipboard(text);
    },

    async openExternal(url) {
      const safeUrl = validateExternalOpenUrl(url);
      if (!safeUrl || typeof window === 'undefined') {
        return false;
      }
      window.open(safeUrl, '_blank', 'noopener,noreferrer');
      return true;
    },

    async getOllamaStatus() {
      return { installed: false, running: false, models: [] };
    },

    async ensureOllamaRunning() {
      return {
        ok: false,
        status: { installed: false, running: false, models: [] },
        message:
          'Automatic local Ollama startup is only supported on desktop. On mobile, point Ollama URL to a reachable network host.',
      };
    },

    async installOllama() {
      return { ok: false, message: 'Automatic Ollama install requires the desktop app.' };
    },

    async pullOllamaModel() {
      return { ok: false, message: 'Downloading Ollama models requires the desktop app.' };
    },

    onOllamaPullProgress() {
      return () => undefined;
    },

    async transcribeAudio(request) {
      const validated = validateTranscribeAudioRequest(request);
      if (!validated.ok) {
        return {
          ok: false,
          providerLabel: 'Input Validation',
          error: { code: 'validation_error', message: validated.message },
        };
      }
      const effective = validated.value.settings ?? cachedSettings;
      const cloudRes = await dispatchCloudTranscribeAudio(validated.value, effective);
      if (cloudRes) {
        return cloudRes;
      }
      const isIos = Capacitor.getPlatform() === 'ios';
      return {
        ok: false,
        providerLabel: 'Mobile Dictation',
        error: {
          code: 'not_configured',
          message: isIos
            ? 'On iPhone and iPad, configure Gemini, Groq, or OpenAI with an API key for in-app voice dictation (or use the microphone key on your keyboard).'
            : 'On Android, configure Gemini, Groq, or OpenAI with an API key for in-app voice dictation (or use the microphone key on your phone keyboard).',
        },
      };
    },

    async synthesizeSpeech(request) {
      const validated = validateSynthesizeSpeechRequest(request);
      if (!validated.ok) {
        return {
          ok: false,
          providerLabel: 'Input Validation',
          error: { code: 'validation_error', message: validated.message },
        };
      }
      const effective = validated.value.settings ?? cachedSettings;
      const cloudRes = await dispatchCloudSynthesizeSpeech(validated.value, effective);
      if (cloudRes) {
        return cloudRes;
      }
      return {
        ok: false,
        providerLabel: 'Cloud TTS',
        error: {
          code: 'not_configured',
          message: 'No cloud TTS API key is configured.',
        },
      };
    },
  };
}
