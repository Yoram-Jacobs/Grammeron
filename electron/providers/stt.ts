import type {
  AppSettings,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '../../src/shared/types';
import {
  dispatchCloudTranscribeAudio,
  mapLanguageToIso639,
  sanitizeSttTranscript,
} from './cloudStt';

export type WhisperPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string }>;

export type LocalWhisperLoader = () => Promise<WhisperPipeline>;

let cachedWhisperPipeline: WhisperPipeline | null = null;
let cachedWhisperPromise: Promise<WhisperPipeline> | null = null;

const ISO_TO_WHISPER_LANGUAGE: Record<string, string> = {
  am: 'amharic',
  ar: 'arabic',
  cs: 'czech',
  da: 'danish',
  de: 'german',
  el: 'greek',
  en: 'english',
  es: 'spanish',
  fa: 'persian',
  fi: 'finnish',
  fil: 'tagalog',
  fr: 'french',
  he: 'hebrew',
  hi: 'hindi',
  hu: 'hungarian',
  id: 'indonesian',
  it: 'italian',
  iw: 'hebrew',
  ja: 'japanese',
  ko: 'korean',
  nb: 'norwegian',
  ne: 'nepali',
  nl: 'dutch',
  nn: 'norwegian',
  no: 'norwegian',
  pl: 'polish',
  pt: 'portuguese',
  ro: 'romanian',
  ru: 'russian',
  si: 'sinhala',
  sv: 'swedish',
  ta: 'tamil',
  th: 'thai',
  tl: 'tagalog',
  tr: 'turkish',
  uk: 'ukrainian',
  vi: 'vietnamese',
  zh: 'chinese',
};

export function mapLanguageToWhisperName(language: string): string | undefined {
  const iso = mapLanguageToIso639(language);
  if (!iso) return undefined;
  return ISO_TO_WHISPER_LANGUAGE[iso];
}

function isNearSilentPcm(samples: number[]): boolean {
  if (samples.length < 1600) return false;
  let peak = 0;
  let sq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = samples[i];
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    sq += v * v;
  }
  const rms = Math.sqrt(sq / samples.length);
  return peak < 0.008 && rms < 0.0025;
}

async function getLocalWhisperPipeline(): Promise<WhisperPipeline> {
  if (cachedWhisperPipeline) return cachedWhisperPipeline;
  if (cachedWhisperPromise) return cachedWhisperPromise;

  cachedWhisperPromise = (async () => {
    // Load ESM @huggingface/transformers via Node 22+ native require(esm) without dynamic eval.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { env, pipeline } = require('@huggingface/transformers') as typeof import('@huggingface/transformers');
    try {
      // Lazy-require Electron and path so stt.ts can be unit-tested without Electron.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { app } = require('electron') as typeof import('electron');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const path = require('node:path') as typeof import('node:path');
      env.cacheDir = path.join(app.getPath('userData'), 'whisper-cache');
    } catch {
      // app.getPath may be unavailable outside Electron.
    }
    env.allowLocalModels = true;
    const pipe = (await pipeline(
      'automatic-speech-recognition',
      'onnx-community/whisper-large-v3-turbo',
      { dtype: 'q8' },
    )) as unknown as WhisperPipeline;
    cachedWhisperPipeline = pipe;
    return pipe;
  })();

  try {
    return await cachedWhisperPromise;
  } catch (err) {
    cachedWhisperPromise = null;
    throw err;
  }
}

export async function dispatchTranscribeAudio(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch = fetch,
  whisperLoader: LocalWhisperLoader = getLocalWhisperPipeline,
): Promise<TranscribeAudioResponse> {
  const cloudResult = await dispatchCloudTranscribeAudio(req, settings, fetchFn);
  if (cloudResult) {
    return cloudResult;
  }

  const providerLabel = 'Local Whisper Large v3 Turbo (On-Device)';
  if (!Array.isArray(req.pcm16k) || req.pcm16k.length === 0) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'validation_error',
        message: 'No 16kHz audio samples were captured for local Whisper.',
      },
    };
  }

  if (isNearSilentPcm(req.pcm16k)) {
    return { ok: true, text: '', providerLabel };
  }

  try {
    const pipe = await whisperLoader();
    const whisperLang = mapLanguageToWhisperName(req.language);
    const result = await pipe(Float32Array.from(req.pcm16k), {
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      do_sample: false,
      temperature: 0,
      no_repeat_ngram_size: 3,
      ...(whisperLang ? { language: whisperLang } : {}),
    });
    const text = typeof result?.text === 'string' ? sanitizeSttTranscript(result.text) : '';
    return { ok: true, text, providerLabel };
  } catch (err) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'provider_error',
        message: `Local Whisper failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      },
    };
  }
}
