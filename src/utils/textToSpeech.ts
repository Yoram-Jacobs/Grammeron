import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { resolveTextPresentation } from '../shared/languages';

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

/**
 * Resolves a BCP-47 locale tag suitable for OS/native TTS engines from the
 * selected language code and text content.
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

export async function stopSpeaking(): Promise<void> {
  activeSessionId += 1;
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
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors in restricted environments.
    }
  }
}

export interface SpeakTextOptions {
  text: string;
  language: string;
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

export async function speakText(options: SpeakTextOptions): Promise<void> {
  const cleaned = options.text.trim();
  if (!cleaned) {
    options.onEnd?.();
    return;
  }

  await stopSpeaking();
  const sessionId = activeSessionId;
  const bcp47 = resolveTtsLanguage(options.language, cleaned);

  if (Capacitor.isNativePlatform()) {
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
    } catch (err) {
      if (sessionId === activeSessionId) {
        options.onError?.(
          err instanceof Error ? err.message : 'Native text-to-speech playback failed.',
        );
      }
    }
    return;
  }

  if (!isTtsSupported()) {
    options.onError?.('Text-to-speech is not supported in this environment.');
    return;
  }

  const synth = window.speechSynthesis;
  const chunks = splitTextForSpeech(cleaned);
  const voices = synth.getVoices();
  const voice = pickBestWebVoice(voices, bcp47);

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
      // Ignore intentional interruption/cancellation errors
      if (event.error === 'interrupted' || event.error === 'canceled') {
        options.onEnd?.();
        return;
      }
      options.onError?.(
        event.error ? `Speech synthesis error: ${event.error}` : 'Text-to-speech playback failed.',
      );
    };

    synth.speak(utterance);
  };

  speakChunk(0);
}
