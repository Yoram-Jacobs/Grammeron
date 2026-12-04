import { describe, expect, it } from 'vitest';
import { supportsAutoDetectTranslation } from '../src/shared/languages';
import {
  CHECK_PROVIDER_REGISTRY,
  getCheckProvider,
  getSecretSettingsFields,
  getTranslateProvider,
  isProviderSelectionExternal,
  isValidCheckProviderId,
  isValidTranslateProviderId,
  TRANSLATE_PROVIDER_REGISTRY,
} from '../src/shared/providerRegistry';
import { DEFAULT_SETTINGS } from '../src/shared/types';

describe('providerRegistry', () => {
  it('registers all check and translate providers with unique IDs', () => {
    const checkIds = CHECK_PROVIDER_REGISTRY.map((p) => p.id);
    const translateIds = TRANSLATE_PROVIDER_REGISTRY.map((p) => p.id);

    expect(new Set(checkIds).size).toBe(checkIds.length);
    expect(new Set(translateIds).size).toBe(translateIds.length);
    expect(isValidCheckProviderId('openrouter-check')).toBe(true);
    expect(isValidCheckProviderId('unknown-check')).toBe(false);
    expect(isValidTranslateProviderId('openrouter-translate')).toBe(true);
    expect(isValidTranslateProviderId('unknown-translate')).toBe(false);
  });

  it('derives deduplicated secret fields from provider descriptors', () => {
    const secrets = getSecretSettingsFields();
    expect(secrets).toContain('geminiCheckApiKey');
    expect(secrets).toContain('claudeCheckApiKey');
    expect(secrets).toContain('groqCheckApiKey');
    expect(secrets).toContain('openRouterCheckApiKey');
    expect(secrets).toContain('openAiCheckApiKey');
    expect(secrets).toContain('openAiTranslateApiKey');
    expect(secrets).toContain('deepLApiKey');
    expect(secrets).toContain('libreTranslateApiKey');
    expect(secrets).toContain('languageToolApiKey');
    expect(new Set(secrets).size).toBe(secrets.length);
  });

  it('computes external status and auto-detect capabilities consistently', () => {
    expect(
      isProviderSelectionExternal('check', {
        ...DEFAULT_SETTINGS,
        checkProvider: 'local-basic',
      }),
    ).toBe(false);

    expect(
      isProviderSelectionExternal('check', {
        ...DEFAULT_SETTINGS,
        checkProvider: 'local-ollama',
        localOllamaUrl: 'http://localhost:11434/v1',
      }),
    ).toBe(false);

    expect(
      isProviderSelectionExternal('check', {
        ...DEFAULT_SETTINGS,
        checkProvider: 'local-ollama',
        localOllamaUrl: 'https://remote.example.com/v1',
      }),
    ).toBe(true);

    expect(
      isProviderSelectionExternal('translate', {
        ...DEFAULT_SETTINGS,
        translateProvider: 'disabled',
      }),
    ).toBe(false);

    expect(supportsAutoDetectTranslation('mymemory-public')).toBe(false);
    expect(supportsAutoDetectTranslation('openrouter-translate')).toBe(true);
    expect(getCheckProvider('openrouter-check').defaultModel).toBe('openrouter/free');
    expect(getTranslateProvider('openrouter-translate').fields?.sharedWithChecker).toBe(true);
  });
});
