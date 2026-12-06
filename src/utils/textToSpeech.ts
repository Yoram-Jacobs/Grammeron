import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { resolveTextPresentation } from '../shared/languages';
import type { SynthesizeSpeechResponse } from '../shared/types';

const SHORT_TO_BCP47: Record<string, string> = {
  en: 'en-US',
  he: 'he-IL',
  iw: 'he-IL',
  ar: 'ar-SA',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  it: 'it-IT',
  pt: 'pt-BR',
  nl: 'nl-NL',
  pl: 'pl-PL',
  ru: 'ru-RU',
  uk: 'uk-UA',
  ja: 'ja-JP',
  zh: 'zh-CN',
  ko: 'ko-KR',
  sv: 'sv-SE',
  da: 'da-DK',
  th: 'th-TH',
};

let activeSessionId = 0;
let activeAudioCtx: AudioContext | null = null;
let activeAudioSource: AudioBufferSourceNode | null = null;

/**
 * Resolves a BCP-47 locale tag suitable for OS/native and cloud TTS engines
 * from the selected language code and text content.
 */
export function resolveTtsLanguage(code: string, text = ''): string {
  const presentation = resolveTextPresentation(code, text);
  const candidate = (presentation.lang ?? code ?? '').trim();
  const lower = candidate.toLowerCase();

  if (lower && lower !== 'auto') {
    if (candidate.includes('-')) return candidate;
    if (SHORT_TO_BCP47[lower]) return SHORT_TO_BCP47[lower];
    return candidate;
  }

  // Fallback script detection for auto mode when non-Latin scripts are present
  if (/[\u0590-\u05FF]/.test(text)) return 'he-IL';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar-SA';
  if (/[\u0E00-\u0E7F]/.test(text)) return 'th-TH';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja-JP';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko-KR';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru-RU';

  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-US';
}

/**
 * Splits long text into natural sentence/line chunks so Chromium/Electron
 * Web SpeechSynthesis does not silently stall on long utterances.
 */
export function splitTextForSpeech(text: string, maxChunkLen = 240): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLen) return [normalized];

  const chunks: string[] = [];
  const segments = normalized.split(/(?<=[.!?。\n])\s+/);

  let current = '';
  for (const segment of segments) {
    const trimmed = segment.trim();
    if (!trimmed) continue;

    if (trimmed.length > maxChunkLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = trimmed.split(/\s+/);
      let piece = '';
      for (const word of words) {
        if (piece && piece.length + 1 + word.length > maxChunkLen) {
          chunks.push(piece);
          piece = word;
        } else {
          piece = piece ? `${piece} ${word}` : word;
        }
      }
      if (piece) chunks.push(piece);
      continue;
    }

    if (current && current.length + 1 + trimmed.length > maxChunkLen) {
      chunks.push(current);
      current = trimmed;
    } else {
      current = current ? `${current} ${trimmed}` : trimmed;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

export function isTtsSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

function stopWebAudioPlayback(): void {
  if (activeAudioSource) {
    try {
      activeAudioSource.onended = null;
      activeAudioSource.stop();
      activeAudioSource.disconnect();
    } catch {
      // Ignore already-stopped source errors.
    }
    activeAudioSource = null;
  }
  if (activeAudioCtx) {
    const ctx = activeAudioCtx;
    activeAudioCtx = null;
    void ctx.close().catch(() => undefined);
  }
}

export async function stopSpeaking(): Promise<void> {
  activeSessionId += 1;
  stopWebAudioPlayback();

  if (Capacitor.isNativePlatform()) {
    try {
      await TextToSpeech.stop();
    } catch {
      // Ignore stop errors if no active native utterance.
    }
    return;
  }

  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore cancel errors in restricted environments.
    }
  }
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function playCloudAudio(
  res: SynthesizeSpeechResponse,
  sessionId: number,
  prewarmedCtx?: AudioContext | null,
  onEnd?: () => void,
  onError?: (message: string) => void,
): Promise<boolean> {
  if (!res.ok || !res.audioBase64) return false;
  if (sessionId !== activeSessionId) return true;

  const AudioCtxCtor = getAudioContextConstructor();
  if (!AudioCtxCtor && !prewarmedCtx) {
    onError?.('Audio playback is unavailable in this environment.');
    return false;
  }

  try {
    const bytes = decodeBase64ToUint8Array(res.audioBase64);
    const mime = (res.mimeType ?? '').toLowerCase();
    const isRawPcm16 = mime.includes('audio/l16') || mime.includes('codec=pcm');

    const ctx = prewarmedCtx ?? new AudioCtxCtor!();
    activeAudioCtx = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    let audioBuffer: AudioBuffer;
    if (isRawPcm16) {
      const sampleRate = res.sampleRate ?? 24_000;
      const sampleCount = Math.floor(bytes.byteLength / 2);
      const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
      audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
      const channel = audioBuffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i += 1) {
        channel[i] = view.getInt16(i * 2, true) / 32768;
      }
    } else {
      const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      audioBuffer = await ctx.decodeAudioData(copy as ArrayBuffer);
    }

    if (sessionId !== activeSessionId) {
      stopWebAudioPlayback();
      return true;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    activeAudioSource = source;

    source.onended = () => {
      if (sessionId !== activeSessionId) return;
      stopWebAudioPlayback();
      onEnd?.();
    };

    source.start(0);
    return true;
  } catch (err) {
    stopWebAudioPlayback();
    if (sessionId === activeSessionId) {
      onError?.(err instanceof Error ? err.message : 'Failed to play synthesized audio.');
    }
    return false;
  }
}

export type CloudTtsSynthesizer = (args: {
  text: string;
  language: string;
}) => Promise<SynthesizeSpeechResponse>;

export interface SpeakTextOptions {
  text: string;
  language: string;
  synthesizeCloud?: CloudTtsSynthesizer;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

function pickBestWebVoice(
  voices: SpeechSynthesisVoice[],
  bcp47: string,
): SpeechSynthesisVoice | undefined {
  if (!voices.length) return undefined;
  const targetLower = bcp47.toLowerCase();
  const baseLang = targetLower.split('-')[0];

  return (
    voices.find((v) => v.lang.toLowerCase() === targetLower && v.localService) ??
    voices.find((v) => v.lang.toLowerCase() === targetLower) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(`${baseLang}-`) && v.localService) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(`${baseLang}-`)) ??
    voices.find((v) => v.lang.toLowerCase() === baseLang)
  );
}

async function waitForWebVoices(
  synth: SpeechSynthesis,
  timeoutMs = 250,
): Promise<SpeechSynthesisVoice[]> {
  const immediate = synth.getVoices();
  if (immediate.length > 0 || typeof synth.addEventListener !== 'function') {
    return immediate;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener('voiceschanged', finish);
      clearTimeout(timer);
      resolve(synth.getVoices());
    };
    const timer = setTimeout(finish, timeoutMs);
    synth.addEventListener('voiceschanged', finish);
  });
}

async function tryCloudFallback(
  options: SpeakTextOptions,
  cleaned: string,
  bcp47: string,
  sessionId: number,
  prewarmedCtx?: AudioContext | null,
): Promise<{ handled: boolean; errorMessage?: string }> {
  if (!options.synthesizeCloud) {
    return { handled: false };
  }
  const cloudRes = await options.synthesizeCloud({ text: cleaned, language: bcp47 });
  if (sessionId !== activeSessionId) {
    return { handled: true };
  }
  if (cloudRes.ok && cloudRes.audioBase64) {
    const played = await playCloudAudio(
      cloudRes,
      sessionId,
      prewarmedCtx,
      options.onEnd,
      options.onError,
    );
    return { handled: played };
  }
  if (cloudRes.error && cloudRes.error.code !== 'not_configured') {
    return { handled: false, errorMessage: cloudRes.error.message };
  }
  return { handled: false };
}

export async function speakText(options: SpeakTextOptions): Promise<void> {
  const cleaned = options.text.trim();
  if (!cleaned) {
    options.onEnd?.();
    return;
  }

  // Create and unlock AudioContext synchronously while inside the user click gesture
  // so cloud audio playback is never blocked after an async IPC/network round-trip.
  let prewarmedCtx: AudioContext | null = null;
  if (!Capacitor.isNativePlatform() && options.synthesizeCloud) {
    const AudioCtxCtor = getAudioContextConstructor();
    if (AudioCtxCtor) {
      try {
        prewarmedCtx = new AudioCtxCtor();
        if (prewarmedCtx.state === 'suspended') {
          void prewarmedCtx.resume().catch(() => undefined);
        }
      } catch {
        prewarmedCtx = null;
      }
    }
  }

  await stopSpeaking();
  const sessionId = activeSessionId;
  if (prewarmedCtx) {
    activeAudioCtx = prewarmedCtx;
  }
  const bcp47 = resolveTtsLanguage(options.language, cleaned);

  if (Capacitor.isNativePlatform()) {
    let nativeSupported = true;
    try {
      const check = await TextToSpeech.isLanguageSupported({ lang: bcp47 });
      nativeSupported = check.supported;
    } catch {
      nativeSupported = true;
    }

    if (nativeSupported) {
      try {
        await TextToSpeech.speak({
          text: cleaned,
          lang: bcp47,
          rate: 1.0,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback',
        });
        if (sessionId === activeSessionId) {
          options.onEnd?.();
        }
        return;
      } catch {
        // Fall through to cloud TTS if native engine fails for this language.
      }
    }

    const cloud = await tryCloudFallback(options, cleaned, bcp47, sessionId);
    if (cloud.handled) return;
    if (sessionId === activeSessionId) {
      options.onError?.(
        cloud.errorMessage ??
          `No native voice installed for ${bcp47}. Install the language voice pack on your device or configure a Gemini/OpenAI API key in Settings.`,
      );
    }
    return;
  }

  if (!isTtsSupported()) {
    const cloud = await tryCloudFallback(options, cleaned, bcp47, sessionId, prewarmedCtx);
    if (cloud.handled) return;
    stopWebAudioPlayback();
    if (sessionId === activeSessionId) {
      options.onError?.(
        cloud.errorMessage ?? 'Text-to-speech is not supported in this environment.',
      );
    }
    return;
  }

  const synth = window.speechSynthesis;
  const voices = await waitForWebVoices(synth);
  if (sessionId !== activeSessionId) return;

  const voice = pickBestWebVoice(voices, bcp47);

  // If no matching local OS voice is found (e.g. Russian-only Windows OneCore or empty
  // Electron voice list), try cloud neural TTS first so every language speaks naturally.
  if (!voice && (voices.length > 0 || options.synthesizeCloud)) {
    const cloud = await tryCloudFallback(options, cleaned, bcp47, sessionId, prewarmedCtx);
    if (cloud.handled) return;
    stopWebAudioPlayback();
    if (voices.length > 0 || cloud.errorMessage) {
      if (sessionId === activeSessionId) {
        options.onError?.(
          cloud.errorMessage ??
            `No local OS voice installed for ${bcp47}. Add a Gemini or OpenAI API key in Settings (or install the ${bcp47} speech pack in system settings).`,
        );
      }
      return;
    }
  }

  stopWebAudioPlayback();

  const chunks = splitTextForSpeech(cleaned);

  const speakChunk = (index: number): void => {
    if (sessionId !== activeSessionId) return;
    if (index >= chunks.length) {
      options.onEnd?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    utterance.lang = bcp47;
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onend = () => {
      if (sessionId !== activeSessionId) return;
      speakChunk(index + 1);
    };

    utterance.onerror = (event) => {
      if (sessionId !== activeSessionId) return;
      if (event.error === 'interrupted' || event.error === 'canceled') {
        options.onEnd?.();
        return;
      }
      // If local Web SpeechSynthesis fails, try cloud neural TTS before surfacing an error.
      void tryCloudFallback(options, cleaned, bcp47, sessionId).then((cloud) => {
        if (cloud.handled || sessionId !== activeSessionId) return;
        options.onError?.(
          cloud.errorMessage ??
            (event.error
              ? `Speech synthesis error: ${event.error}`
              : 'Text-to-speech playback failed.'),
        );
      });
    };

    synth.speak(utterance);
  };

  speakChunk(0);
}
