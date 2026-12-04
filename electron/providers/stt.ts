import { resolveSttCapability } from '../../src/shared/providerRegistry';
import type {
  AppSettings,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export type WhisperPipeline = (
  audio: Float32Array,
  options?: Record<string, unknown>,
) => Promise<{ text?: string }>;

export type LocalWhisperLoader = () => Promise<WhisperPipeline>;

let cachedWhisperPipeline: WhisperPipeline | null = null;
let cachedWhisperPromise: Promise<WhisperPipeline> | null = null;

function mapLanguageToIso639(language: string): string | undefined {
  const trimmed = (language || '').trim().toLowerCase();
  if (!trimmed || trimmed === 'auto') return undefined;
  const base = trimmed.split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : undefined;
}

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

async function transcribeWithGemini(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch,
): Promise<TranscribeAudioResponse> {
  const model = settings.geminiCheckModel.trim() || 'gemini-2.5-flash';
  const apiKey = settings.geminiCheckApiKey.trim();
  const providerLabel = `Google Gemini (${model})`;

  if (!req.audioBase64) {
    return {
      ok: false,
      providerLabel,
      error: { code: 'validation_error', message: 'No audio data was captured.' },
    };
  }

  const langHint =
    req.language && req.language !== 'auto'
      ? ` The spoken language is ${req.language}.`
      : '';
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Transcribe the spoken audio verbatim with accurate punctuation and capitalization.${langHint} Return only the transcribed text.`,
              },
              {
                inlineData: {
                  mimeType: req.mimeType || 'audio/webm',
                  data: req.audioBase64,
                },
              },
            ],
          },
        ],
        generationConfig: { temperature: 0 },
      }),
    });

    if (!res.ok) {
      return {
        ok: false,
        providerLabel,
        error: {
          code: res.status === 401 || res.status === 403 ? 'auth_error' : 'provider_error',
          message: `Gemini transcription returned HTTP ${res.status}.`,
        },
      };
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    return { ok: true, text, providerLabel };
  } catch (err) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'network_error',
        message: `Could not reach Gemini for transcription: ${err instanceof Error ? err.message : 'Network error'}`,
      },
    };
  }
}

async function transcribeWithOpenAiAudio(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch,
): Promise<TranscribeAudioResponse> {
  const urlCheck = validateHttpUrl(settings.openAiCheckUrl);
  const providerLabel = 'OpenAI-Compatible Whisper';
  if (!urlCheck.valid || !urlCheck.normalized || !req.audioBase64) {
    return {
      ok: false,
      providerLabel,
      error: { code: 'not_configured', message: 'Valid endpoint URL and audio data required.' },
    };
  }

  const base = urlCheck.normalized.replace(/\/chat\/completions$/i, '');
  const endpoint = `${base}/audio/transcriptions`;
  const isGroq = base.includes('groq.com');
  const whisperModel = isGroq ? 'whisper-large-v3' : 'whisper-1';

  const bytes = Buffer.from(req.audioBase64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: req.mimeType || 'audio/webm' }), 'dictation.webm');
  form.append('model', whisperModel);
  const iso = mapLanguageToIso639(req.language);
  if (iso) {
    form.append('language', iso);
  }

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.openAiCheckApiKey.trim()}`,
      },
      body: form,
    });

    if (!res.ok) {
      return {
        ok: false,
        providerLabel,
        error: {
          code: res.status === 401 || res.status === 403 ? 'auth_error' : 'provider_error',
          message: `Audio transcription endpoint returned HTTP ${res.status}.`,
        },
      };
    }

    const payload = (await res.json()) as { text?: unknown };
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    return { ok: true, text, providerLabel };
  } catch (err) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'network_error',
        message: `Audio transcription request failed: ${err instanceof Error ? err.message : 'Network error'}`,
      },
    };
  }
}

export async function dispatchTranscribeAudio(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch = fetch,
  whisperLoader: LocalWhisperLoader = getLocalWhisperPipeline,
): Promise<TranscribeAudioResponse> {
  const capability = resolveSttCapability(settings);

  if (capability.provider === 'gemini') {
    return transcribeWithGemini(req, settings, fetchFn);
  }
  if (capability.provider === 'groq') {
    return transcribeWithOpenAiAudio(
      req,
      {
        ...settings,
        openAiCheckUrl: 'https://api.groq.com/openai/v1',
        openAiCheckApiKey: settings.groqCheckApiKey,
      },
      fetchFn,
    );
  }
  if (capability.provider === 'openai') {
    return transcribeWithOpenAiAudio(req, settings, fetchFn);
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
