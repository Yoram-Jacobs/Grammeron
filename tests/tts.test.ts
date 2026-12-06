// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { validateSynthesizeSpeechRequest } from '../electron/ipcValidation';
import { dispatchCloudSynthesizeSpeech } from '../electron/providers/cloudTts';
import { DEFAULT_SETTINGS } from '../src/shared/types';
import { resolveTtsLanguage, speakText } from '../src/utils/textToSpeech';

describe('multilingual TTS (OS + cloud neural fallback)', () => {
  it('validates synthesize speech requests cleanly', () => {
    expect(validateSynthesizeSpeechRequest({ text: '', language: 'he' }).ok).toBe(false);
    expect(validateSynthesizeSpeechRequest({ text: 'a'.repeat(5001), language: 'en' }).ok).toBe(
      false,
    );
    const valid = validateSynthesizeSpeechRequest({ text: 'שלום עולם', language: 'he-IL' });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.text).toBe('שלום עולם');
      expect(valid.value.language).toBe('he-IL');
    }
  });

  it('synthesizes audio via Google Gemini TTS when Gemini API key is configured', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    data: 'AAAA',
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                  },
                },
              ],
            },
          },
        ],
      }),
    })) as unknown as typeof fetch;

    const res = await dispatchCloudSynthesizeSpeech(
      { text: 'שלום עולם', language: 'he-IL' },
      { ...DEFAULT_SETTINGS, offlineOnly: false, geminiCheckApiKey: 'test-gemini-key' },
      fetchMock,
    );

    expect(res).not.toBeNull();
    expect(res?.ok).toBe(true);
    expect(res?.audioBase64).toBe('AAAA');
    expect(res?.sampleRate).toBe(24000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchMock as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(String(url)).toContain('gemini-2.5-flash-preview-tts:generateContent');
    expect((init as RequestInit).headers).toMatchObject({ 'x-goog-api-key': 'test-gemini-key' });
    expect(JSON.parse(String((init as RequestInit).body)).generationConfig.responseModalities).toEqual([
      'AUDIO',
    ]);

    const offlineRes = await dispatchCloudSynthesizeSpeech(
      { text: 'שלום', language: 'he-IL' },
      { ...DEFAULT_SETTINGS, offlineOnly: true, geminiCheckApiKey: 'test-gemini-key' },
      fetchMock,
    );
    expect(offlineRes).toBeNull();
  });

  it('routes non-matching languages (e.g. Hebrew on Russian-only Windows) to cloud neural TTS', async () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const startMock = vi.fn();
    const cloudMock = vi.fn(async () => ({
      ok: true,
      providerLabel: 'Google Gemini TTS',
      audioBase64: 'AAAAAA==',
      mimeType: 'audio/L16;codec=pcm;rate=24000',
      sampleRate: 24000,
    }));

    class MockUtterance {
      text: string;
      lang = '';
      voice: SpeechSynthesisVoice | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    class MockAudioContext {
      state = 'running';
      destination = {};
      createBuffer(_channels: number, length: number, _rate: number) {
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }
      createBufferSource() {
        return {
          buffer: null,
          connect: vi.fn(),
          start: startMock,
          stop: vi.fn(),
          disconnect: vi.fn(),
          onended: null as (() => void) | null,
        };
      }
      close = vi.fn(async () => undefined);
    }

    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    vi.stubGlobal('AudioContext', MockAudioContext);
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak: speakMock,
        cancel: cancelMock,
        getVoices: () => [{ lang: 'ru-RU', name: 'Microsoft Irina', localService: true }],
      },
    });

    try {
      expect(resolveTtsLanguage('auto', 'שלום עולם')).toBe('he-IL');

      await speakText({
        text: 'שלום עולם',
        language: 'he',
        synthesizeCloud: cloudMock,
      });

      expect(speakMock).not.toHaveBeenCalled();
      expect(cloudMock).toHaveBeenCalledWith({ text: 'שלום עולם', language: 'he-IL' });
      expect(startMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
