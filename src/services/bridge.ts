import { copyToClipboard } from '../utils/clipboard';
import { type GrammeronBridge } from '../shared/desktopContract';
import { DEFAULT_CHECK_LANGUAGES } from '../shared/languages';
import { runLocalBasicCheck } from '../shared/localChecker';
import { DEFAULT_SETTINGS, type AppSettings } from '../shared/types';

export type { GrammeronBridge };

declare global {
  interface Window {
    grammeron?: GrammeronBridge;
  }
}

let browserFallbackSettings: AppSettings = { ...DEFAULT_SETTINGS };

export function createGrammeronBridge(): GrammeronBridge {
  if (typeof window !== 'undefined' && window.grammeron) {
    return window.grammeron;
  }

  return {
    async checkText(request) {
      const effective = request.settings ?? browserFallbackSettings;
      if (effective.checkProvider === 'local-basic') {
        return runLocalBasicCheck(request.text, request.language);
      }
      if (effective.offlineOnly) {
        return {
          ok: false,
          providerId: effective.checkProvider,
          providerLabel: 'External Checking Disabled',
          isExternal: false,
          issues: [],
          error: {
            code: 'offline_mode',
            message: 'Offline-Only Mode is enabled.',
            actionHint: 'Switch to Built-in Local Basic Checker or disable Offline-Only Mode.',
          },
        };
      }
      return {
        ok: false,
        providerId: effective.checkProvider,
        providerLabel: 'Desktop Bridge Unavailable',
        isExternal: false,
        issues: [],
        error: {
          code: 'provider_error',
          message: 'External providers require the Grammeron desktop app runtime.',
          actionHint: 'Run Grammeron via Electron, or select Built-in Local Basic Checker.',
        },
      };
    },

    async translateText(request) {
      const effective = request.settings ?? browserFallbackSettings;
      return {
        ok: false,
        providerId: effective.translateProvider,
        providerLabel: 'Desktop Bridge Unavailable',
        isExternal: false,
        sourceLang: request.sourceLang,
        targetLang: request.targetLang,
        error: {
          code: 'provider_error',
          message: 'Translation providers require the Grammeron desktop app runtime.',
          actionHint: 'Launch Grammeron via Electron to run translation requests.',
        },
      };
    },

    async listCheckLanguages() {
      return DEFAULT_CHECK_LANGUAGES;
    },

    async getSettings() {
      return { ...browserFallbackSettings };
    },

    async saveSettings(settings) {
      browserFallbackSettings = { ...settings };
      return { ...browserFallbackSettings };
    },

    async testConnection() {
      return {
        ok: false,
        providerLabel: 'Desktop Bridge Unavailable',
        message: 'Connection tests run inside the Electron main process.',
        code: 'desktop_only',
      };
    },

    async copyText(text) {
      return copyToClipboard(text);
    },

    async openExternal(url) {
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer');
        return true;
      }
      return false;
    },

    async getOllamaStatus() {
      return { installed: false, running: false, models: [] };
    },

    async ensureOllamaRunning() {
      return {
        ok: false,
        status: { installed: false, running: false, models: [] },
        message: 'Local Ollama management requires the desktop app runtime.',
      };
    },

    async installOllama() {
      return { ok: false, message: 'Automatic install requires the desktop app runtime.' };
    },

    async pullOllamaModel() {
      return { ok: false, message: 'Model download requires the desktop app runtime.' };
    },

    onOllamaPullProgress() {
      return () => undefined;
    },

    async transcribeAudio() {
      return {
        ok: false,
        providerLabel: 'Desktop Bridge Unavailable',
        error: {
          code: 'provider_error',
          message: 'Speech-to-text dictation runs inside the Electron desktop app.',
        },
      };
    },
  };
}
