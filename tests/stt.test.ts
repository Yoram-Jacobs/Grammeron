import { describe, expect, it, vi } from 'vitest';
import { dispatchCloudTranscribeAudio, sanitizeSttTranscript } from '../electron/providers/cloudStt';
import { dispatchTranscribeAudio, mapLanguageToWhisperName } from '../electron/providers/stt';
import { resolveSttCapability } from '../src/shared/providerRegistry';
import { DEFAULT_SETTINGS } from '../src/shared/types';
import {
  encodePcm16kToWavBytes,
  preprocessSpeechPcm16k,
  resampleTo16kMono,
} from '../src/utils/audioRecorder';
import {
  appendDictatedText,
  insertDictatedTextAtSelection,
  startUnifiedDictation,
  type NativeSpeechPlugin,
} from '../src/utils/nativeDictation';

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

  it('transcribes via injected local Whisper adapter with anti-hallucination settings and full language mapping', async () => {
    expect(mapLanguageToWhisperName('ru-RU')).toBe('russian');
    expect(mapLanguageToWhisperName('uk')).toBe('ukrainian');
    expect(mapLanguageToWhisperName('ar-SA')).toBe('arabic');
    expect(mapLanguageToWhisperName('zh-TW')).toBe('chinese');
    expect(mapLanguageToWhisperName('am-ET')).toBe('amharic');
    expect(mapLanguageToWhisperName('ne-NP')).toBe('nepali');
    expect(mapLanguageToWhisperName('si-LK')).toBe('sinhala');
    expect(mapLanguageToWhisperName('ta-IN')).toBe('tamil');
    expect(mapLanguageToWhisperName('fil-PH')).toBe('tagalog');
    expect(mapLanguageToWhisperName('tl-PH')).toBe('tagalog');
    expect(mapLanguageToWhisperName('vi-VN')).toBe('vietnamese');

    let capturedOptions: Record<string, unknown> | undefined;
    const res = await dispatchTranscribeAudio(
      { pcm16k: [0.1, -0.1, 0.2], language: 'he-IL' },
      { ...DEFAULT_SETTINGS, offlineOnly: true },
      fetch,
      async () => async (_audio, options) => {
        capturedOptions = options;
        return { text: '  שלום עולם  ' };
      },
    );

    expect(res.ok).toBe(true);
    expect(res.text).toBe('שלום עולם');
    expect(capturedOptions).toMatchObject({
      task: 'transcribe',
      language: 'hebrew',
      do_sample: false,
      temperature: 0,
      no_repeat_ngram_size: 3,
      chunk_length_s: 30,
      stride_length_s: 5,
    });
  });

  it('skips silent local Whisper buffers and validates empty samples', async () => {
    const missing = await dispatchTranscribeAudio(
      { pcm16k: [], language: 'en-US' },
      { ...DEFAULT_SETTINGS, offlineOnly: true },
      fetch,
      async () => async () => ({ text: 'never called' }),
    );
    expect(missing.ok).toBe(false);
    expect(missing.error?.code).toBe('validation_error');

    const pipeSpy = vi.fn(async () => ({ text: 'Should not run on silence' }));
    const silentSamples = new Array<number>(3200).fill(0.0005);
    const silentRes = await dispatchTranscribeAudio(
      { pcm16k: silentSamples, language: 'en-US' },
      { ...DEFAULT_SETTINGS, offlineOnly: true },
      fetch,
      async () => pipeSpy,
    );
    expect(silentRes.ok).toBe(true);
    expect(silentRes.text).toBe('');
    expect(pipeSpy).not.toHaveBeenCalled();
  });

  it('downmixes, resamples to 16kHz, trims/normalizes speech PCM, and writes valid WAV headers', () => {
    const left = new Float32Array(4800).fill(0.4);
    const right = new Float32Array(4800).fill(0.2);
    const resampled = resampleTo16kMono([left, right], 48000);
    expect(resampled.length).toBe(1600);
    expect(resampled[0]).toBeCloseTo(0.3, 4);

    const silentResult = preprocessSpeechPcm16k(new Float32Array(3200).fill(0.001));
    expect(silentResult.isSilent).toBe(true);

    // 1 second of silence + quiet speech burst + 1 second of silence @ 16kHz
    const signal = new Float32Array(40_000);
    for (let i = 16_000; i < 19_200; i += 1) {
      signal[i] = Math.sin(i * 0.1) * 0.1;
    }
    const processed = preprocessSpeechPcm16k(signal);
    expect(processed.isSilent).toBe(false);
    expect(processed.samples.length).toBeLessThan(signal.length);
    const peak = Math.max(...Array.from(processed.samples, Math.abs));
    expect(peak).toBeGreaterThan(0.35);

    const wav = encodePcm16kToWavBytes(new Float32Array([0, 0.5, -0.5]));
    expect(wav.byteLength).toBe(44 + 6);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');

    // Quiet speech (0.02 amplitude) with a single 0.45 transient click spike must still boost clearly
    const quietWithSpike = new Float32Array(24_000);
    for (let i = 4_000; i < 20_000; i += 1) {
      quietWithSpike[i] = Math.sin(i * 0.15) * 0.02;
    }
    quietWithSpike[6_000] = 0.45;
    const boosted = preprocessSpeechPcm16k(quietWithSpike);
    expect(boosted.isSilent).toBe(false);
    // Mid-phrase speech sample around i=10_000 (index ~9_200 after padding) must be boosted well above 0.10
    let bodyMax = 0;
    for (let i = 4_500; i < boosted.samples.length - 4_000; i += 1) {
      bodyMax = Math.max(bodyMax, Math.abs(boosted.samples[i]));
    }
    expect(bodyMax).toBeGreaterThan(0.15);
    expect(Math.max(...Array.from(boosted.samples, Math.abs))).toBeLessThanOrEqual(0.96);
  });

  it('strips non-speech artifacts and sends strict verbatim settings to Gemini and Whisper APIs', async () => {
    expect(sanitizeSttTranscript('[silence]\nHello there.')).toBe('Hello there.');
    expect(sanitizeSttTranscript('```\n"Exact words."\n```')).toBe('Exact words.');
    expect(sanitizeSttTranscript('(Blank Audio)')).toBe('');

    const geminiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '[silence]\nspoken verbatim' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const geminiRes = await dispatchCloudTranscribeAudio(
      { audioBase64: 'AAAA', mimeType: 'audio/wav', language: 'en-US' },
      { ...DEFAULT_SETTINGS, checkProvider: 'gemini-check', geminiCheckApiKey: 'AIza-key' },
      geminiFetch,
    );
    expect(geminiRes?.ok).toBe(true);
    expect(geminiRes?.text).toBe('spoken verbatim');

    const geminiBody = JSON.parse(String(geminiFetch.mock.calls[0][1]?.body));
    expect(geminiBody.systemInstruction.parts[0].text).toContain('NEVER invent');
    expect(geminiBody.generationConfig).toEqual({ temperature: 0, topP: 0.1, topK: 1 });

    const groqFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ text: ' Exact transcript ' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const groqRes = await dispatchCloudTranscribeAudio(
      { audioBase64: 'AAAA', mimeType: 'audio/wav', language: 'he-IL' },
      { ...DEFAULT_SETTINGS, checkProvider: 'groq-check', groqCheckApiKey: 'gsk-key' },
      groqFetch,
    );
    expect(groqRes?.ok).toBe(true);
    expect(groqRes?.text).toBe('Exact transcript');
    const form = groqFetch.mock.calls[0][1]?.body as FormData;
    expect(form.get('temperature')).toBe('0');
    expect(form.get('language')).toBe('he');
    expect((form.get('file') as File).name).toBe('dictation.wav');

    const thoughtGeminiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Internal thinking trace' },
                  { text: 'שלום נארין' },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const cleanGeminiStt = await dispatchCloudTranscribeAudio(
      { audioBase64: 'AAAA', mimeType: 'audio/wav', language: 'he-IL' },
      { ...DEFAULT_SETTINGS, checkProvider: 'gemini-check', geminiCheckApiKey: 'AIza-key' },
      thoughtGeminiFetch,
    );
    expect(cleanGeminiStt?.ok).toBe(true);
    expect(cleanGeminiStt?.text).toBe('שלום נארין');
  });

  it('uses Android native SpeechRecognizer when available on Capacitor Android', async () => {
    expect(appendDictatedText('Hello', 'world')).toBe('Hello world');
    expect(appendDictatedText('Hello ', 'world')).toBe('Hello world');

    const listeners: Record<string, (data: unknown) => void> = {};
    let startArgs: { language?: string; preferOffline?: boolean } | undefined;
    const stopSpy = vi.fn(async () => {
      listeners.speechResult?.({ text: 'שלום עולם', isFinal: true });
    });

    const mockPlugin: NativeSpeechPlugin = {
      isAvailable: vi.fn(async () => ({ available: true })),
      startListening: vi.fn(async (opts) => {
        startArgs = opts;
        return { listening: true };
      }),
      stopListening: stopSpy,
      cancelListening: vi.fn(async () => undefined),
      addListener: vi.fn(async (eventName: string, fn: (data: unknown) => void) => {
        listeners[eventName] = fn;
        return { remove: async () => undefined };
      }) as unknown as NativeSpeechPlugin['addListener'],
    };

    const session = await startUnifiedDictation({
      language: 'he',
      offlineOnly: true,
      onTranscribeAudio: vi.fn(async () => ({ ok: true, text: 'fallback' })),
      nativePlugin: mockPlugin,
      isAndroidNative: true,
    });

    expect(startArgs).toEqual({ language: 'he-IL', preferOffline: true });
    const transcript = await session.stop();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(transcript).toBe('שלום עולם');
  });

  it('triggers onSpeechPause after 3 seconds of silence following Android speechPartial', async () => {
    vi.useFakeTimers();
    try {
      const listeners: Record<string, (data: unknown) => void> = {};
      const pauseSpy = vi.fn();
      let startOpts: { pauseSilenceMs?: number } | undefined;

      const mockPlugin: NativeSpeechPlugin = {
        isAvailable: vi.fn(async () => ({ available: true })),
        startListening: vi.fn(async (opts) => {
          startOpts = opts;
          return { listening: true };
        }),
        stopListening: vi.fn(async () => {
          listeners.speechResult?.({ text: 'Hello pause', isFinal: true });
        }),
        cancelListening: vi.fn(async () => undefined),
        addListener: vi.fn(async (eventName: string, fn: (data: unknown) => void) => {
          listeners[eventName] = fn;
          return { remove: async () => undefined };
        }) as unknown as NativeSpeechPlugin['addListener'],
      };

      const session = await startUnifiedDictation({
        language: 'en-US',
        offlineOnly: false,
        pauseSilenceMs: 3000,
        onSpeechPause: pauseSpy,
        onTranscribeAudio: vi.fn(async () => ({ ok: true, text: '' })),
        nativePlugin: mockPlugin,
        isAndroidNative: true,
      });

      expect(startOpts?.pauseSilenceMs).toBe(3000);
      listeners.speechPartial?.({ text: 'Hello' });
      vi.advanceTimersByTime(2500);
      expect(pauseSpy).not.toHaveBeenCalled();

      // New speech resets the 3s silence window
      listeners.speechPartial?.({ text: 'Hello pause' });
      vi.advanceTimersByTime(2500);
      expect(pauseSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(550);
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      session.cancel();
    } finally {
      vi.useRealTimers();
    }
  });

  it('passes alternateLanguages and forwards Android speechResult detectedLanguage', async () => {
    const listeners: Record<string, (data: unknown) => void> = {};
    const onDetectedLanguage = vi.fn();
    let startArgs: { language?: string; alternateLanguages?: string[]; preferOffline?: boolean } | undefined;

    const mockPlugin: NativeSpeechPlugin = {
      isAvailable: vi.fn(async () => ({ available: true })),
      startListening: vi.fn(async (opts) => {
        startArgs = opts;
        return { listening: true };
      }),
      stopListening: vi.fn(async () => {
        listeners.speechResult?.({
          text: 'Hello there',
          isFinal: true,
          detectedLanguage: 'en-US',
        });
      }),
      cancelListening: vi.fn(async () => undefined),
      addListener: vi.fn(async (eventName: string, fn: (data: unknown) => void) => {
        listeners[eventName] = fn;
        return { remove: async () => undefined };
      }) as unknown as NativeSpeechPlugin['addListener'],
    };

    const session = await startUnifiedDictation({
      language: 'he',
      alternateLanguages: ['en'],
      offlineOnly: false,
      onDetectedLanguage,
      onTranscribeAudio: vi.fn(async () => ({ ok: true, text: '' })),
      nativePlugin: mockPlugin,
      isAndroidNative: true,
    });

    expect(startArgs).toEqual({
      language: 'he-IL',
      alternateLanguages: ['en-US'],
      preferOffline: false,
    });
    const transcript = await session.stop();
    expect(transcript).toBe('Hello there');
    expect(onDetectedLanguage).toHaveBeenCalledWith('en-US');
  });

  it('inserts or replaces dictated words cleanly at a middle cursor or selected range', () => {
    // Append at end
    expect(insertDictatedTextAtSelection('Hello', 'world')).toEqual({
      nextText: 'Hello world',
      nextCursor: 11,
    });

    // Insert in middle after existing space before next word
    const midSpace = insertDictatedTextAtSelection('Hello world', 'dear', 6, 6);
    expect(midSpace).toEqual({
      nextText: 'Hello dear world',
      nextCursor: 10,
    });

    // Continue dictating sequentially at updated middle cursor
    const midSecond = insertDictatedTextAtSelection(
      midSpace.nextText,
      'old',
      midSpace.nextCursor,
      midSpace.nextCursor,
    );
    expect(midSecond).toEqual({
      nextText: 'Hello dear old world',
      nextCursor: 14,
    });

    // Replace selected word in middle of sentence
    expect(insertDictatedTextAtSelection('Hello bad world.', 'great', 6, 9)).toEqual({
      nextText: 'Hello great world.',
      nextCursor: 11,
    });

    // Replace selected word right before punctuation without adding extra space before period
    expect(insertDictatedTextAtSelection('Hello bad.', 'great', 6, 9)).toEqual({
      nextText: 'Hello great.',
      nextCursor: 11,
    });

    // Works cleanly with RTL Hebrew text & selection replacement
    expect(insertDictatedTextAtSelection('שלום עולם ישן.', 'חדש', 10, 13)).toEqual({
      nextText: 'שלום עולם חדש.',
      nextCursor: 13,
    });
  });
});
