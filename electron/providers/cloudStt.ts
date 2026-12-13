import { resolveSttCapability } from '../../src/shared/providerRegistry';
import type {
  AppSettings,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const NON_SPEECH_ARTIFACT_RE =
  /^(?:\[(?:silence|inaudible|no[\s_-]?speech|no[\s_-]?audio|blank[\s_-]?audio|music|applause|noise|laughter|background\s+noise)\]|\((?:silence|inaudible|no[\s_-]?speech|no[\s_-]?audio|blank[\s_-]?audio|music|applause|noise)\)|subtitles\s+by\b.*|transcribed\s+by\b.*|captioned\s+by\b.*|amara\.org.*|\.+)$/i;

/**
 * Cleans STT transcript output and discards known non-speech tags or captioning
 * artifacts that audio models hallucinate on quiet/noisy segments.
 */
export function sanitizeSttTranscript(raw: string): string {
  let text = (raw || '').trim();
  if (!text) return '';

  // Strip surrounding markdown code fences or balanced quote wrappers occasionally emitted by LLMs.
  text = text.replace(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/i, '$1').trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }

  // Filter pure non-speech / caption credit lines.
  const keptLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !NON_SPEECH_ARTIFACT_RE.test(line));

  return keptLines.join(' ').replace(/\s+/g, ' ').trim();
}

export function mapLanguageToIso639(language: string): string | undefined {
  const trimmed = (language || '').trim().toLowerCase();
  if (!trimmed || trimmed === 'auto') return undefined;
  const base = trimmed.split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : undefined;
}

function resolveAudioFilename(mimeType: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('wav')) return 'dictation.wav';
  if (mime.includes('ogg')) return 'dictation.ogg';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'dictation.m4a';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'dictation.mp3';
  if (mime.includes('flac')) return 'dictation.flac';
  return 'dictation.webm';
}

function decodeBase64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function transcribeWithGemini(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch,
): Promise<TranscribeAudioResponse> {
  const model = settings.geminiCheckModel.trim() || 'gemini-3.8-flash';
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
      ? ` The spoken language is ${req.language}. Keep the transcript in that spoken language unless another language is clearly spoken.`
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
        systemInstruction: {
          parts: [
            {
              text:
                'You are a strictly verbatim speech-to-text transcriber. ' +
                'Transcribe ONLY the exact words clearly spoken in the audio. ' +
                'NEVER invent, guess, extrapolate, complete cut-off sentences, paraphrase, correct the speaker, or translate. ' +
                'If the audio contains only silence, breathing, clicks, music, or unintelligible noise with no clear speech, return an empty string. ' +
                'Output ONLY the verbatim transcript text with standard punctuation, and no commentary, tags, quotes, or brackets.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Transcribe the spoken audio strictly word-for-word.${langHint}`,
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
        generationConfig: {
          temperature: 0,
          topP: 0.1,
          topK: 1,
        },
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
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.filter((p) => p.thought !== true && typeof p.text === 'string')
        .map((p) => p.text ?? '')
        .join('') ?? '';
    const text = sanitizeSttTranscript(rawText);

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

  const mime = req.mimeType || 'audio/webm';
  const bytes = decodeBase64ToBytes(req.audioBase64);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), resolveAudioFilename(mime));
  form.append('model', whisperModel);
  form.append('temperature', '0');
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
    const text = typeof payload.text === 'string' ? sanitizeSttTranscript(payload.text) : '';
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

/**
 * Dispatches cloud speech-to-text providers (Gemini, Groq, or OpenAI Whisper)
 * using portable Web/Fetch APIs compatible with both Electron and Android WebView.
 */
export async function dispatchCloudTranscribeAudio(
  req: TranscribeAudioRequest,
  settings: AppSettings,
  fetchFn: typeof fetch = fetch,
): Promise<TranscribeAudioResponse | null> {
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
  return null;
}
