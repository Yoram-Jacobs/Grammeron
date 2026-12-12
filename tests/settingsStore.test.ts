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

  it('migrates legacy OpenRouter and deprecated supplier model IDs on load while preserving active models', async () => {
    const mem = createMemoryStorage(
      JSON.stringify({
        version: 1,
        preferences: {
          openRouterCheckModel: 'meta-llama/llama-3.3-70b-instruct:free',
          geminiCheckModel: 'gemini-2.5-flash',
          claudeCheckModel: 'claude-3-5-haiku-latest',
          groqCheckModel: 'llama-3.3-70b-versatile',
          openAiCheckModel: 'gpt-4o-mini',
          openAiTranslateModel: 'gpt-4o-mini',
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
    expect(loaded.geminiCheckModel).toBe('gemini-3.8-flash');
    expect(loaded.claudeCheckModel).toBe('claude-haiku-5-5');
    expect(loaded.groqCheckModel).toBe('openai/gpt-oss-20b');
    expect(loaded.openAiCheckModel).toBe('gpt-6-luna');
    expect(loaded.openAiTranslateModel).toBe('gpt-6-luna');

    const liteStore = createSettingsStore({
      storage: createMemoryStorage(
        JSON.stringify({
          version: 1,
          preferences: {
            geminiCheckModel: 'gemini-3.5-flash-lite',
          },
        }),
      ).storage,
      cipher: {
        isAvailable: () => false,
        encrypt: (s) => s,
        decrypt: (s) => s,
      },
    });
    const liteLoaded = await liteStore.load();
    expect(liteLoaded.geminiCheckModel).toBe('gemini-3.5-flash-lite');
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
