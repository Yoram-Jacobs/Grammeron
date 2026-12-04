import { describe, expect, it } from 'vitest';
import { createSettingsStore } from '../electron/settingsStore';
import { DEFAULT_SETTINGS } from '../src/shared/types';

function createMemoryStorage(initial: string | null = null) {
  let content = initial;
  return {
    getRaw: () => content,
    storage: {
      async readText() {
        return content;
      },
      async writeTextAtomic(payload: string) {
        content = payload;
      },
    },
  };
}

describe('settingsStore', () => {
  it('encrypts secret fields separately from preferences and decrypts on load', async () => {
    const mem = createMemoryStorage();
    const b64Cipher = {
      isAvailable: () => true,
      encrypt: (plain: string) => Buffer.from(plain, 'utf8').toString('base64'),
      decrypt: (cipher: string) => Buffer.from(cipher, 'base64').toString('utf8'),
    };
    const store = createSettingsStore({
      storage: mem.storage,
      cipher: b64Cipher,
    });

    await store.save({
      ...DEFAULT_SETTINGS,
      openRouterCheckApiKey: 'sk-or-secret',
      deepLApiKey: 'deepl-secret',
    });

    const raw = mem.getRaw() ?? '';
    expect(raw).not.toContain('sk-or-secret');
    expect(raw).not.toContain('deepl-secret');
    const parsed = JSON.parse(raw);
    expect(parsed.preferences.openRouterCheckApiKey).toBeUndefined();
    expect(parsed.encryptedSecrets.openRouterCheckApiKey).toBe(
      Buffer.from('sk-or-secret', 'utf8').toString('base64'),
    );

    const freshStore = createSettingsStore({
      storage: mem.storage,
      cipher: b64Cipher,
    });
    const loaded = await freshStore.load();
    expect(loaded.openRouterCheckApiKey).toBe('sk-or-secret');
    expect(loaded.deepLApiKey).toBe('deepl-secret');
  });

  it('migrates legacy OpenRouter model IDs on load', async () => {
    const mem = createMemoryStorage(
      JSON.stringify({
        version: 1,
        preferences: {
          openRouterCheckModel: 'meta-llama/llama-3.3-70b-instruct:free',
        },
      }),
    );

    const store = createSettingsStore({
      storage: mem.storage,
      cipher: {
        isAvailable: () => false,
        encrypt: (s) => s,
        decrypt: (s) => s,
      },
    });

    const loaded = await store.load();
    expect(loaded.openRouterCheckModel).toBe(DEFAULT_SETTINGS.openRouterCheckModel);
  });

  it('retains session-only secrets in memory when OS cipher is unavailable', async () => {
    const mem = createMemoryStorage();
    const store = createSettingsStore({
      storage: mem.storage,
      cipher: {
        isAvailable: () => false,
        encrypt: (s) => s,
        decrypt: (s) => s,
      },
    });

    await store.save({
      ...DEFAULT_SETTINGS,
      geminiCheckApiKey: 'AIza-session-key',
    });

    const loaded = await store.load();
    expect(loaded.geminiCheckApiKey).toBe('AIza-session-key');
  });
});
