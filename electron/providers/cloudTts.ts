import type {
  AppSettings,
  SynthesizeSpeechRequest,
  SynthesizeSpeechResponse,
} from '../../src/shared/types';
import { validateHttpUrl } from '../ipcValidation';

const GEMINI_TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function parseSampleRate(mimeType?: string): number {
  if (!mimeType) return 24_000;
  const match = /rate=(\d+)/i.exec(mimeType);
  if (!match) return 24_000;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 8_000 && parsed <= 96_000 ? parsed : 24_000;
}

async function synthesizeWithGeminiModel(
  model: string,
  req: SynthesizeSpeechRequest,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<SynthesizeSpeechResponse & { retryableModelError?: boolean }> {
  const providerLabel = `Google Gemini TTS (${model})`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);

  const langHint =
    req.language && req.language.toLowerCase() !== 'auto'
      ? ` in ${req.language}`
      : '';

  try {
    const res = await fetchFn(
      `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `Read the following text aloud naturally${langHint} without adding any commentary:\n\n${req.text}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: 'Kore',
                },
              },
            },
          },
        }),
        signal: controller.signal,
      },
    );

    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // Ignore non-JSON error body.
      }
      return {
        ok: false,
        providerLabel,
        retryableModelError: res.status === 404 || res.status === 400,
        error: {
          code: res.status === 401 || res.status === 403 ? 'auth_error' : 'provider_error',
          message: `Gemini TTS failed: ${detail}`,
        },
      };
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { data?: string; mimeType?: string };
          }>;
        };
      }>;
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((p) => typeof p.inlineData?.data === 'string' && p.inlineData.data.length > 0);
    if (!audioPart?.inlineData?.data) {
      return {
        ok: false,
        providerLabel,
        error: {
          code: 'malformed_response',
          message: 'Gemini TTS returned no audio data.',
        },
      };
    }

    const mimeType = audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
    return {
      ok: true,
      providerLabel,
      audioBase64: audioPart.inlineData.data,
      mimeType,
      sampleRate: parseSampleRate(mimeType),
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'network_error',
        message: err instanceof Error ? err.message : 'Gemini TTS network request failed.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeWithGemini(
  req: SynthesizeSpeechRequest,
  apiKey: string,
  fetchFn: typeof fetch,
): Promise<SynthesizeSpeechResponse> {
  let lastResult: SynthesizeSpeechResponse = {
    ok: false,
    providerLabel: 'Google Gemini TTS',
    error: { code: 'provider_error', message: 'Gemini TTS failed.' },
  };
  for (const model of GEMINI_TTS_MODELS) {
    const res = await synthesizeWithGeminiModel(model, req, apiKey, fetchFn);
    if (res.ok) return res;
    lastResult = res;
    if (!res.retryableModelError) break;
  }
  return lastResult;
}

async function synthesizeWithOpenAi(
  req: SynthesizeSpeechRequest,
  apiKey: string,
  baseUrl: string,
  fetchFn: typeof fetch,
): Promise<SynthesizeSpeechResponse> {
  const providerLabel = 'OpenAI TTS (tts-1)';
  const urlCheck = validateHttpUrl(baseUrl || 'https://api.openai.com/v1');
  if (!urlCheck.valid || !urlCheck.normalized) {
    return {
      ok: false,
      providerLabel,
      error: { code: 'validation_error', message: urlCheck.reason ?? 'Invalid OpenAI base URL for TTS.' },
    };
  }

  const endpoint = `${urlCheck.normalized.replace(/\/+$/, '')}/audio/speech`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'tts-1',
        voice: 'alloy',
        input: req.text,
        response_format: 'mp3',
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        providerLabel,
        error: {
          code: res.status === 401 || res.status === 403 ? 'auth_error' : 'provider_error',
          message: `OpenAI TTS failed (HTTP ${res.status}).`,
        },
      };
    }

    const buffer = await res.arrayBuffer();
    if (!buffer.byteLength) {
      return {
        ok: false,
        providerLabel,
        error: { code: 'malformed_response', message: 'OpenAI TTS returned empty audio.' },
      };
    }

    return {
      ok: true,
      providerLabel,
      audioBase64: bytesToBase64(new Uint8Array(buffer)),
      mimeType: 'audio/mpeg',
    };
  } catch (err) {
    return {
      ok: false,
      providerLabel,
      error: {
        code: 'network_error',
        message: err instanceof Error ? err.message : 'OpenAI TTS request failed.',
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Attempts cloud neural TTS when online and a Gemini or OpenAI API key is configured.
 * Returns null if offline or no cloud TTS credentials are available.
 */
export async function dispatchCloudSynthesizeSpeech(
  req: SynthesizeSpeechRequest,
  settings: AppSettings,
  fetchFn: typeof fetch = fetch,
): Promise<SynthesizeSpeechResponse | null> {
  if (settings.offlineOnly) {
    return null;
  }

  const geminiKey = settings.geminiCheckApiKey.trim();
  if (geminiKey) {
    return synthesizeWithGemini(req, geminiKey, fetchFn);
  }

  const openaiKey =
    settings.openAiCheckApiKey.trim() || settings.openAiTranslateApiKey.trim();
  if (openaiKey) {
    const baseUrl =
      settings.openAiCheckUrl.trim() ||
      settings.openAiTranslateUrl.trim() ||
      'https://api.openai.com/v1';
    return synthesizeWithOpenAi(req, openaiKey, baseUrl, fetchFn);
  }

  return null;
}
