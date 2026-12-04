import { resolveSttCapability } from '../../src/shared/providerRegistry';
import type {
  AppSettings,
  TranscribeAudioRequest,
  TranscribeAudioResponse,
} from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function mapLanguageToIso639(language: string): string | undefined {
  const trimmed = (language || '').trim().toLowerCase();
  if (!trimmed || trimmed === 'auto') return undefined;
  const base = trimmed.split('-')[0];
  return /^[a-z]{2,3}$/.test(base) ? base : undefined;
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

  const bytes = decodeBase64ToBytes(req.audioBase64);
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
