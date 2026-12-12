import {
  getSecretSettingsFields,
  type SettingsStringField,
} from '../src/shared/providerRegistry';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/shared/types';
import { sanitizeSettings } from './ipcValidation';

const SECRET_FIELDS = getSecretSettingsFields();

type SecretField = SettingsStringField;

interface StoredEnvelope {
  version: 1;
  preferences: Omit<AppSettings, SecretField>;
  encryptedSecrets?: Partial<Record<SecretField, string>>;
}

export interface SettingsStorageAdapter {
  readText: () => Promise<string | null>;
  writeTextAtomic: (payload: string) => Promise<void>;
}

export interface SecretCipherAdapter {
  isAvailable: () => boolean;
  encrypt: (plaintext: string) => string;
  decrypt: (ciphertext: string) => string;
}

export interface SettingsStore {
  load: () => Promise<AppSettings>;
  save: (next: AppSettings) => Promise<AppSettings>;
  getInMemory: () => AppSettings;
}

const LEGACY_OPENROUTER_MODEL = 'meta-llama/llama-3.3-70b-instruct:free';
const LEGACY_GEMINI_MODELS = new Set(['gemini-2.5-flash', 'gemini-3.5-flash']);

export function migrateStoredPreferences(raw: Record<string, unknown>): Record<string, unknown> {
  const next = { ...raw };
  if (
    typeof next.openRouterCheckModel === 'string' &&
    next.openRouterCheckModel.trim() === LEGACY_OPENROUTER_MODEL
  ) {
    next.openRouterCheckModel = DEFAULT_SETTINGS.openRouterCheckModel;
  }
  if (
    typeof next.geminiCheckModel === 'string' &&
    LEGACY_GEMINI_MODELS.has(next.geminiCheckModel.trim())
  ) {
    next.geminiCheckModel = DEFAULT_SETTINGS.geminiCheckModel;
  }
  return next;
}

export function createSettingsStore(deps: {
  storage: SettingsStorageAdapter;
  cipher: SecretCipherAdapter;
}): SettingsStore {
  let inMemorySettings: AppSettings = { ...DEFAULT_SETTINGS };
  let writeQueue: Promise<void> = Promise.resolve();

  return {
    async load(): Promise<AppSettings> {
      try {
        const raw = await deps.storage.readText();
        if (!raw) {
          return { ...inMemorySettings };
        }
        const parsed = JSON.parse(raw) as StoredEnvelope;
        if (!parsed || typeof parsed !== 'object' || !parsed.preferences) {
          return { ...inMemorySettings };
        }

        const migrated = migrateStoredPreferences({
          ...DEFAULT_SETTINGS,
          ...parsed.preferences,
        });
        const base = sanitizeSettings(migrated);

        if (parsed.encryptedSecrets && deps.cipher.isAvailable()) {
          for (const field of SECRET_FIELDS) {
            const encrypted = parsed.encryptedSecrets[field];
            if (encrypted) {
              try {
                base[field] = deps.cipher.decrypt(encrypted);
              } catch {
                base[field] = '';
              }
            }
          }
        }

        // Preserve any session-only secrets already held in memory for this run
        for (const field of SECRET_FIELDS) {
          if (!base[field] && inMemorySettings[field]) {
            base[field] = inMemorySettings[field];
          }
        }

        inMemorySettings = base;
        return { ...base };
      } catch {
        return { ...inMemorySettings };
      }
    },

    async save(next: AppSettings): Promise<AppSettings> {
      const sanitized = sanitizeSettings(next);
      inMemorySettings = { ...sanitized };

      const preferences = { ...sanitized } as Record<string, unknown>;
      for (const field of SECRET_FIELDS) {
        delete preferences[field];
      }

      const envelope: StoredEnvelope = {
        version: 1,
        preferences: preferences as Omit<AppSettings, SecretField>,
      };

      if (deps.cipher.isAvailable()) {
        const encryptedSecrets: Partial<Record<SecretField, string>> = {};
        for (const field of SECRET_FIELDS) {
          const value = sanitized[field];
          if (value) {
            encryptedSecrets[field] = deps.cipher.encrypt(value);
          }
        }
        envelope.encryptedSecrets = encryptedSecrets;
      }

      const payload = JSON.stringify(envelope, null, 2);
      const pendingWrite = writeQueue.then(() => deps.storage.writeTextAtomic(payload));
      writeQueue = pendingWrite.catch(() => {});
      await pendingWrite;

      return { ...sanitized };
    },

    getInMemory(): AppSettings {
      return { ...inMemorySettings };
    },
  };
}

let defaultStore: SettingsStore | null = null;

function getDefaultStore(): SettingsStore {
  if (defaultStore) return defaultStore;

  // Lazy-require Electron and Node fs so unit tests can import createSettingsStore without Electron.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app, safeStorage } = require('electron') as typeof import('electron');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require('node:fs/promises') as typeof import('node:fs/promises');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require('node:path') as typeof import('node:path');

  const getSettingsPath = () => path.join(app.getPath('userData'), 'grammeron-settings.json');

  defaultStore = createSettingsStore({
    storage: {
      async readText() {
        try {
          return await fs.readFile(getSettingsPath(), 'utf8');
        } catch {
          return null;
        }
      },
      async writeTextAtomic(payload: string) {
        const targetPath = getSettingsPath();
        await fs.mkdir(path.dirname(targetPath), { recursive: true });
        const tempPath = `${targetPath}.tmp`;
        await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
        await fs.rename(tempPath, targetPath);
      },
    },
    cipher: {
      isAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (plaintext: string) => safeStorage.encryptString(plaintext).toString('base64'),
      decrypt: (ciphertext: string) =>
        safeStorage.decryptString(Buffer.from(ciphertext, 'base64')),
    },
  });

  return defaultStore;
}

export async function loadSettings(): Promise<AppSettings> {
  return getDefaultStore().load();
}

export async function saveSettings(next: AppSettings): Promise<AppSettings> {
  return getDefaultStore().save(next);
}

export function getInMemorySettings(): AppSettings {
  return getDefaultStore().getInMemory();
}
