import { describe, expect, it } from 'vitest';
import { dispatchTranscribeAudio } from '../electron/providers/stt';
import { resolveSttCapability } from '../src/shared/providerRegistry';
import { DEFAULT_SETTINGS } from '../src/shared/types';

describe('stt & capability routing', () => {
  it('resolves encoded vs pcm16k capability from provider and offline settings', () => {
    expect(
      resolveSttCapability({
        ...DEFAULT_SETTINGS,
        offlineOnly: false,
        checkProvider: 'gemini-check',
        geminiCheckApiKey: 'AIza-key',
      }),
    ).toEqual({ provider: 'gemini', audioFormat: 'encoded' });

    expect(
      resolveSttCapability({
        ...DEFAULT_SETTINGS,
        offlineOnly: true,
        checkProvider: 'gemini-check',
        geminiCheckApiKey: 'AIza-key',
      }),
    ).toEqual({ provider: 'local-whisper', audioFormat: 'pcm16k' });

    expect(
      resolveSttCapability({
        ...DEFAULT_SETTINGS,
        offlineOnly: false,
        checkProvider: 'languagetool-public',
      }),
    ).toEqual({ provider: 'local-whisper', audioFormat: 'pcm16k' });
  });

  it('transcribes via injected local Whisper adapter without Electron', async () => {
    let capturedLang: unknown;
    const res = await dispatchTranscribeAudio(
      { pcm16k: [0.1, -0.1, 0.2], language: 'he-IL' },
      { ...DEFAULT_SETTINGS, offlineOnly: true },
      fetch,
      async () => async (_audio, options) => {
        capturedLang = options?.language;
        return { text: '  שלום עולם  ' };
      },
    );

    expect(res.ok).toBe(true);
    expect(res.text).toBe('שלום עולם');
    expect(capturedLang).toBe('hebrew');
  });

  it('returns validation_error when local Whisper receives empty pcm16k samples', async () => {
    const res = await dispatchTranscribeAudio(
      { pcm16k: [], language: 'en-US' },
      { ...DEFAULT_SETTINGS, offlineOnly: true },
      fetch,
      async () => async () => ({ text: 'never called' }),
    );

    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('validation_error');
  });
});
