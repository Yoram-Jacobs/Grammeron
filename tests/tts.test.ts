// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { validateSynthesizeSpeechRequest } from '../electron/ipcValidation';
import { dispatchCloudSynthesizeSpeech } from '../electron/providers/cloudTts';
import { applySpokenHighlight } from '../src/shared/textEngine';
import { DEFAULT_SETTINGS } from '../src/shared/types';
import {
  clampTtsRate,
  resolveTtsLanguage,
  resolveWordRangeAtIndex,
  setActiveSpeechRate,
  speakText,
  splitTextForSpeechWithOffsets,
  stopSpeaking,
  tokenizeSpokenWords,
} from '../src/utils/textToSpeech';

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
    expect(String(url)).toContain('gemini-3.8-flash-tts:generateContent');
    expect((init as RequestInit).headers).toMatchObject({ 'x-goog-api-key': 'test-gemini-key' });
    const parsedBody = JSON.parse(String((init as RequestInit).body));
    expect(parsedBody.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(parsedBody.contents[0].parts[0].text).toBe('שלום עולם');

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
      currentTime = 0;
      destination = {};
      createBuffer(_channels: number, length: number, _rate: number) {
        const data = new Float32Array(length);
        return { duration: 2, getChannelData: () => data };
      }
      createBufferSource() {
        return {
          buffer: null,
          playbackRate: { value: 1 },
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
      expect(resolveTtsLanguage('auto', 'ሰላም ዓለም')).toBe('am-ET');
      expect(resolveTtsLanguage('am', 'hello')).toBe('am-ET');
      expect(resolveTtsLanguage('auto', 'नमस्ते नेपाल')).toBe('ne-NP');
      expect(resolveTtsLanguage('ne', 'hello')).toBe('ne-NP');
      expect(resolveTtsLanguage('auto', 'ආයුබෝවන් ශ්‍රී ලංකා')).toBe('si-LK');
      expect(resolveTtsLanguage('si', 'hello')).toBe('si-LK');
      expect(resolveTtsLanguage('auto', 'வணக்கம் தமிழ்')).toBe('ta-IN');
      expect(resolveTtsLanguage('ta', 'hello')).toBe('ta-IN');
      expect(resolveTtsLanguage('fil', 'Kumusta')).toBe('fil-PH');
      expect(resolveTtsLanguage('tl', 'Kumusta')).toBe('fil-PH');
      expect(resolveTtsLanguage('auto', 'Xin chào Việt Nam')).toBe('vi-VN');
      expect(resolveTtsLanguage('vi', 'hello')).toBe('vi-VN');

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

  it('tracks word offsets cleanly across chunks, punctuation, and annotated segments', () => {
    const sample = '  Hello, Grammeron! Learning Hebrew: שלום עולם.';
    const words = tokenizeSpokenWords(sample);
    expect(words.map((w) => sample.slice(w.start, w.end))).toEqual([
      'Hello',
      'Grammeron',
      'Learning',
      'Hebrew',
      'שלום',
      'עולם',
    ]);

    const chunks = splitTextForSpeechWithOffsets(sample, 22);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(sample.slice(c.start, c.end)).toBe(c.text);
    }

    const firstRange = resolveWordRangeAtIndex(chunks[0].text, 0, 0, chunks[0].start);
    expect(firstRange).not.toBeNull();
    expect(sample.slice(firstRange!.start, firstRange!.end)).toBe('Hello');

    const baseSegments = [
      { kind: 'plain' as const, text: 'Hello ', start: 0, end: 6 },
      { kind: 'issue' as const, text: 'werld', start: 6, end: 11 },
    ];
    const highlighted = applySpokenHighlight(baseSegments, { start: 6, end: 11 });
    expect(highlighted.find((s) => s.isSpoken)?.text).toBe('werld');
    expect(highlighted.map((s) => s.text).join('')).toBe('Hello werld');

    const amharic = 'ሰላም፡ዓለም። እንዴት ነህ?';
    const amharicWords = tokenizeSpokenWords(amharic);
    expect(amharicWords.map((w) => amharic.slice(w.start, w.end))).toEqual([
      'ሰላም',
      'ዓለም',
      'እንዴት',
      'ነህ',
    ]);

    const nepali = 'नमस्ते नेपाल। कस्तो छ?';
    const nepaliWords = tokenizeSpokenWords(nepali);
    expect(nepaliWords.map((w) => nepali.slice(w.start, w.end))).toEqual([
      'नमस्ते',
      'नेपाल',
      'कस्तो',
      'छ',
    ]);

    const sinhala = 'ආයුබෝවන්, ශ්‍රී ලංකා!';
    expect(tokenizeSpokenWords(sinhala).map((w) => sinhala.slice(w.start, w.end))).toEqual([
      'ආයුබෝවන්',
      'ශ්‍රී',
      'ලංකා',
    ]);

    const tamil = 'வணக்கம், நலமா?';
    expect(tokenizeSpokenWords(tamil).map((w) => tamil.slice(w.start, w.end))).toEqual([
      'வணக்கம்',
      'நலமா',
    ]);
  });

  it('applies clamped reading speed, startOffset resume, and live cloud playbackRate updates', async () => {
    expect(clampTtsRate(undefined)).toBe(1);
    expect(clampTtsRate(0.2)).toBe(0.5);
    expect(clampTtsRate(4)).toBe(2);
    expect(clampTtsRate(1.25)).toBe(1.25);

    const createdSources: Array<{ playbackRate: { value: number } }> = [];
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
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    class MockAudioContext {
      state = 'running';
      currentTime = 0.5;
      destination = {};
      createBuffer(_channels: number, length: number, _rate: number) {
        const data = new Float32Array(length);
        return { duration: 4, getChannelData: () => data };
      }
      createBufferSource() {
        const src = {
          buffer: null,
          playbackRate: { value: 1 },
          connect: vi.fn(),
          start: startMock,
          stop: vi.fn(),
          disconnect: vi.fn(),
          onended: null as (() => void) | null,
        };
        createdSources.push(src);
        return src;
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
        getVoices: () => [{ lang: 'en-US', name: 'English US', localService: true }],
      },
    });

    try {
      await speakText({
        text: 'Hello world from Grammeron',
        language: 'en-US',
        rate: 1.5,
        startOffset: 6,
      });
      expect(speakMock).toHaveBeenCalledTimes(1);
      const utt = speakMock.mock.calls[0][0] as MockUtterance;
      expect(utt.text).toBe('world from Grammeron');
      expect(utt.rate).toBe(1.5);
      expect(setActiveSpeechRate(1.75)).toBe(false);

      await speakText({
        text: 'שלום עולם',
        language: 'he',
        rate: 0.75,
        synthesizeCloud: cloudMock,
      });
      expect(createdSources).toHaveLength(1);
      expect(createdSources[0].playbackRate.value).toBe(0.75);
      expect(setActiveSpeechRate(1.5)).toBe(true);
      expect(createdSources[0].playbackRate.value).toBe(1.5);

      await stopSpeaking();
      expect(setActiveSpeechRate(1)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('normalizes and loudness-boosts quiet cloud TTS audio without clipping and sets full OS volume', async () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const startMock = vi.fn();
    let capturedPcm: Float32Array | null = null;

    // Encode 1600 samples (~67ms @ 24kHz) of quiet 0.05-peak PCM audio
    const sampleCount = 1600;
    const rawBytes = new Uint8Array(sampleCount * 2);
    const view = new DataView(rawBytes.buffer);
    for (let i = 0; i < sampleCount; i += 1) {
      view.setInt16(i * 2, Math.round(Math.sin(i * 0.2) * 1600), true);
    }
    let bin = '';
    for (let i = 0; i < rawBytes.length; i += 1) bin += String.fromCharCode(rawBytes[i]);
    const quietBase64 = btoa(bin);

    const cloudMock = vi.fn(async () => ({
      ok: true,
      providerLabel: 'Google Gemini TTS',
      audioBase64: quietBase64,
      mimeType: 'audio/L16;codec=pcm;rate=24000',
      sampleRate: 24000,
    }));

    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      voice: SpeechSynthesisVoice | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const createdGainValues: number[] = [];
    const createdCompressorThresholds: number[] = [];

    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createBuffer(_channels: number, length: number, _rate: number) {
        capturedPcm = new Float32Array(length);
        return { duration: 1, numberOfChannels: 1, sampleRate: 24000, getChannelData: () => capturedPcm! };
      }
      createGain() {
        const gainNode = {
          gain: { value: 1 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        Object.defineProperty(gainNode.gain, 'value', {
          get: () => createdGainValues[createdGainValues.length - 1] ?? 1,
          set: (v: number) => {
            createdGainValues.push(v);
          },
        });
        return gainNode;
      }
      createDynamicsCompressor() {
        const comp = {
          threshold: { value: -24 },
          knee: { value: 30 },
          ratio: { value: 12 },
          attack: { value: 0.003 },
          release: { value: 0.25 },
          connect: vi.fn(),
          disconnect: vi.fn(),
        };
        Object.defineProperty(comp.threshold, 'value', {
          get: () => createdCompressorThresholds[createdCompressorThresholds.length - 1] ?? -24,
          set: (v: number) => {
            createdCompressorThresholds.push(v);
          },
        });
        return comp;
      }
      createBufferSource() {
        return {
          buffer: null,
          playbackRate: { value: 1 },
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
        getVoices: () => [{ lang: 'en-US', name: 'English US', localService: true }],
      },
    });

    try {
      await speakText({ text: 'Hello loud check', language: 'en-US' });
      const utt = speakMock.mock.calls[0][0] as MockUtterance;
      expect(utt.volume).toBe(1);

      await speakText({ text: 'שלום בקול רם', language: 'he', synthesizeCloud: cloudMock });
      expect(startMock).toHaveBeenCalledTimes(1);
      expect(createdGainValues).toContain(1.45);
      expect(createdCompressorThresholds).toContain(-10);
      expect(capturedPcm).not.toBeNull();
      const boostedPeak = Math.max(...Array.from(capturedPcm!, Math.abs));
      expect(boostedPeak).toBeGreaterThan(0.2);
      expect(boostedPeak).toBeLessThanOrEqual(0.95);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
