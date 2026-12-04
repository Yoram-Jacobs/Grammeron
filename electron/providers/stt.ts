import type {
  AppSettings,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '../../src/shared/types';
import { dispatchCloudTranscribeAudio, mapLanguageToIso639 } from './cloudStt';

export type WhisperPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string }>;

export type LocalWhisperLoader = () => Promise<WhisperPipeline>;

let cachedWhisperPipeline: WhisperPipeline | null = null;
let cachedWhisperPromise: Promise<WhisperPipeline> | null = null;

function mapLanguageToWhisperName(language: string): string | undefined {
  const iso = mapLanguageToIso639(language);
  if (!iso) return undefined;
  if (iso === 'en') return 'english';
  if (iso === 'he' || iso === 'iw') return 'hebrew';
  if (iso === 'es') return 'spanish';
  if (iso === 'fr') return 'french';
  if (iso === 'de') return 'german';
  if (iso === 'th') return 'thai';
  return undefined;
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
      'Xenova/whisper-base',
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

  const providerLabel = 'Local Whisper (On-Device)';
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

  try {
    const pipe = await whisperLoader();
    const whisperLang = mapLanguageToWhisperName(req.language);
    const result = await pipe(Float32Array.from(req.pcm16k), {
      task: 'transcribe',
      ...(whisperLang ? { language: whisperLang } : {}),
    });
    const text = typeof result?.text === 'string' ? result.text.trim() : '';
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
