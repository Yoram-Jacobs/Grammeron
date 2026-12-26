import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { resolveTextPresentation } from '../shared/languages';
import type { TextRange } from '../shared/textEngine';
import type { SynthesizeSpeechResponse } from '../shared/types';
import { normalizeSpeechBuffer } from './audioDynamics';

export interface NativeTtsPlugin {
  isLanguageSupported(options: { lang: string }): Promise<{ supported: boolean }>;
  speak(options: {
    text: string;
    lang: string;
    rate?: number;
    pitch?: number;
    volume?: number;
    gainMb?: number;
  }): Promise<void>;
  stop(): Promise<void>;
  addListener(
    eventName: 'speechRangeStart',
    listenerFunc: (data: { start: number; end: number }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeTts = registerPlugin<NativeTtsPlugin>('NativeTts');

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
  am: 'am-ET',
  ne: 'ne-NP',
  si: 'si-LK',
  ta: 'ta-IN',
  fil: 'fil-PH',
  tl: 'fil-PH',
  vi: 'vi-VN',
};

export const TTS_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export function clampTtsRate(rate?: number): number {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return 1;
  return Math.min(2, Math.max(0.5, Math.round(rate * 100) / 100));
}

export interface SpeechChunk {
  text: string;
  start: number;
  end: number;
}

export interface SpokenWordToken {
  start: number;
  end: number;
  weight: number;
}

let activeSessionId = 0;
let activeAudioCtx: AudioContext | null = null;
let activeAudioSource: AudioBufferSourceNode | null = null;
let activeGainNode: GainNode | null = null;
let activeCompressorNode: DynamicsCompressorNode | null = null;
let activeProgressTimer: ReturnType<typeof setInterval> | null = null;
let activeRangeListener: PluginListenerHandle | null = null;
let activeClearOnStop: (() => void) | null = null;
let activePlaybackRate = 1;
let accumulatedAudioScaledSec = 0;
let lastAudioTimeSec = 0;

export function resolveSpeechBcp47Tag(code: string): string | undefined {
  const trimmed = (code ?? '').trim();
  const lower = trimmed.toLowerCase();
  if (!lower || lower === 'auto') {
    return undefined;
  }
  if (trimmed.includes('-')) {
    return trimmed;
  }
  return SHORT_TO_BCP47[lower] ?? trimmed;
}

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
  if (/[\u1200-\u137F]/.test(text)) return 'am-ET';
  if (/[\u0900-\u097F]/.test(text)) return 'ne-NP';
  if (/[\u0D80-\u0DFF]/.test(text)) return 'si-LK';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  if (/[\u0E00-\u0E7F]/.test(text)) return 'th-TH';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja-JP';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko-KR';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru-RU';
  if (/[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/.test(text)) {
    return 'vi-VN';
  }

  if (typeof navigator !== 'undefined' && navigator.language) {
    return navigator.language;
  }
  return 'en-US';
}

/**
 * Tokenizes words with exact `[start, end]` character offsets in the source
 * text and relative spoken-duration weights (used for AudioContext progress sync).
 */
export function tokenizeSpokenWords(text: string, baseOffset = 0): SpokenWordToken[] {
  const tokens: SpokenWordToken[] = [];
  const wordRe = /[^\s\u1361]+/g;
  let match: RegExpExecArray | null;

  while ((match = wordRe.exec(text)) !== null) {
    const raw = match[0];
    let localStart = match.index;
    let localEnd = localStart + raw.length;

    const leadingEdge = raw.match(/^["'“”‘’(\[{<«]+/);
    if (leadingEdge && leadingEdge[0].length < raw.length) {
      localStart += leadingEdge[0].length;
    }

    const innerSlice = text.slice(localStart, localEnd);
    const trailingEdge = innerSlice.match(/[.,!?;:…"'”’)\]}>»።፣፤፥፦፧፨।॥]+$/);
    const trailingLen = trailingEdge?.[0].length ?? 0;
    if (trailingLen > 0 && trailingLen < innerSlice.length) {
      localEnd -= trailingLen;
    }

    let pauseWeight = 0;
    if (/[.!?。\n።፧।॥]/.test(raw)) pauseWeight = 4.5;
    else if (/[,;:،؛፣፤፥]/.test(raw)) pauseWeight = 2;

    const coreLen = Math.max(1, localEnd - localStart);
    tokens.push({
      start: baseOffset + localStart,
      end: baseOffset + localEnd,
      weight: Math.max(2, Math.sqrt(coreLen) * 2.2) + pauseWeight,
    });
  }

  return tokens;
}

/**
 * Maps an engine-reported character index (and optional length) within a spoken
 * chunk back to clean word `[start, end]` offsets in the original text.
 */
export function resolveWordRangeAtIndex(
  chunkText: string,
  charIndex: number,
  charLength = 0,
  baseOffset = 0,
): TextRange | null {
  if (!chunkText) return null;
  const clamped = Math.max(0, Math.min(charIndex, chunkText.length - 1));

  if (charLength > 0 && clamped + charLength <= chunkText.length) {
    const slice = chunkText.slice(clamped, clamped + charLength);
    if (slice.trim().length > 0) {
      const tokens = tokenizeSpokenWords(slice, baseOffset + clamped);
      if (tokens.length > 0) {
        return { start: tokens[0].start, end: tokens[tokens.length - 1].end };
      }
    }
  }

  const tokens = tokenizeSpokenWords(chunkText, baseOffset);
  const absIndex = baseOffset + clamped;
  const exact = tokens.find((tok) => absIndex >= tok.start && absIndex < tok.end);
  if (exact) return { start: exact.start, end: exact.end };

  const next = tokens.find((tok) => tok.start >= absIndex);
  if (next) return { start: next.start, end: next.end };

  return null;
}

/**
 * Splits long text into natural sentence/line chunks while preserving exact
 * `[start, end]` character offsets in the original string.
 */
export function splitTextForSpeechWithOffsets(
  text: string,
  maxChunkLen = 240,
): SpeechChunk[] {
  const leading = text.length - text.trimStart().length;
  const trimmedEnd = text.trimEnd().length;
  if (leading >= trimmedEnd) return [];

  if (trimmedEnd - leading <= maxChunkLen) {
    return [{ text: text.slice(leading, trimmedEnd), start: leading, end: trimmedEnd }];
  }

  const chunks: SpeechChunk[] = [];
  let cursor = leading;

  const pushSpan = (spanStart: number, spanEnd: number) => {
    let s = spanStart;
    while (s < spanEnd && /\s/.test(text[s])) s += 1;
    let e = spanEnd;
    while (e > s && /\s/.test(text[e - 1])) e -= 1;
    if (s < e) {
      chunks.push({ text: text.slice(s, e), start: s, end: e });
    }
  };

  while (cursor < trimmedEnd) {
    while (cursor < trimmedEnd && /\s/.test(text[cursor])) cursor += 1;
    if (cursor >= trimmedEnd) break;

    const maxEnd = Math.min(trimmedEnd, cursor + maxChunkLen);
    if (maxEnd >= trimmedEnd) {
      pushSpan(cursor, trimmedEnd);
      break;
    }

    const windowSlice = text.slice(cursor, maxEnd);
    let splitOffset = -1;

    // Prefer splitting cleanly after sentence-ending punctuation or newline.
    const sentenceBreakRe = /[.!?。\n።፧।॥](?=\s|$)/g;
    let m: RegExpExecArray | null;
    while ((m = sentenceBreakRe.exec(windowSlice)) !== null) {
      splitOffset = m.index + 1;
    }

    if (splitOffset <= 0) {
      const lastSpace = windowSlice.search(/\s+\S*$/);
      if (lastSpace > 0) {
        splitOffset = lastSpace;
      } else {
        splitOffset = maxEnd - cursor;
      }
    }

    const chunkEnd = cursor + splitOffset;
    pushSpan(cursor, chunkEnd);
    cursor = chunkEnd;
  }

  return chunks;
}

/**
 * Convenience string-only chunker used by callers that do not need offsets.
 */
export function splitTextForSpeech(text: string, maxChunkLen = 240): string[] {
  return splitTextForSpeechWithOffsets(text, maxChunkLen).map((c) => c.text);
}

export function isTtsSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Gently scrolls a textarea so the currently highlighted spoken `<mark>` inside
 * its mirrored backdrop remains visible while reading long passages.
 */
export function scrollSpokenWordIntoView(
  textarea: HTMLTextAreaElement | null,
  backdrop: HTMLElement | null,
): void {
  if (!textarea || !backdrop || textarea.clientHeight <= 0) return;
  const activeMark = backdrop.querySelector<HTMLElement>('[data-spoken-word="true"]');
  if (!activeMark) return;

  const markTop = activeMark.offsetTop;
  const markBottom = markTop + activeMark.offsetHeight;
  const viewTop = textarea.scrollTop;
  const viewBottom = viewTop + textarea.clientHeight;
  const pad = 28;

  if (markTop < viewTop + pad) {
    textarea.scrollTop = Math.max(0, markTop - pad);
    backdrop.scrollTop = textarea.scrollTop;
  } else if (markBottom > viewBottom - pad) {
    textarea.scrollTop = Math.max(0, markBottom - textarea.clientHeight + pad);
    backdrop.scrollTop = textarea.scrollTop;
  }
}

function clearActiveProgressTimer(): void {
  if (activeProgressTimer !== null) {
    clearInterval(activeProgressTimer);
    activeProgressTimer = null;
  }
}

function stopWebAudioPlayback(): void {
  clearActiveProgressTimer();
  activePlaybackRate = 1;
  accumulatedAudioScaledSec = 0;
  lastAudioTimeSec = 0;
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
  if (activeGainNode) {
    try {
      activeGainNode.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    activeGainNode = null;
  }
  if (activeCompressorNode) {
    try {
      activeCompressorNode.disconnect();
    } catch {
      // Ignore disconnect errors.
    }
    activeCompressorNode = null;
  }
  if (activeAudioCtx) {
    const ctx = activeAudioCtx;
    activeAudioCtx = null;
    void ctx.close().catch(() => undefined);
  }
}

/**
 * Updates reading speed live when cloud neural audio is playing.
 * Returns `true` if updated seamlessly in-place, or `false` if OS/native TTS is
 * active (caller may choose to restart from the current word).
 */
export function setActiveSpeechRate(nextRate: number): boolean {
  const clamped = clampTtsRate(nextRate);
  if (activeAudioSource && activeAudioCtx) {
    const now = activeAudioCtx.currentTime ?? lastAudioTimeSec;
    accumulatedAudioScaledSec += Math.max(0, now - lastAudioTimeSec) * activePlaybackRate;
    lastAudioTimeSec = now;
    activePlaybackRate = clamped;
    try {
      activeAudioSource.playbackRate.value = clamped;
    } catch {
      // Ignore playbackRate assignment errors in restricted environments.
    }
    return true;
  }
  return false;
}

export async function stopSpeaking(): Promise<void> {
  activeSessionId += 1;
  stopWebAudioPlayback();

  if (activeRangeListener) {
    const handle = activeRangeListener;
    activeRangeListener = null;
    try {
      await handle.remove();
    } catch {
      // Ignore listener removal errors.
    }
  }

  if (activeClearOnStop) {
    const clearFn = activeClearOnStop;
    activeClearOnStop = null;
    clearFn();
  }

  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() === 'android') {
      try {
        await NativeTts.stop();
      } catch {
        // Ignore stop errors if boosted native TTS plugin was inactive.
      }
    }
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

function startTimedWordProgression(
  text: string,
  baseOffset: number,
  durationSec: number,
  getElapsedSec: () => number,
  sessionId: number,
  onWord?: (range: TextRange | null) => void,
): void {
  clearActiveProgressTimer();
  if (!onWord) return;

  const tokens = tokenizeSpokenWords(text, baseOffset);
  if (tokens.length === 0) return;

  const totalWeight = tokens.reduce((sum, tok) => sum + tok.weight, 0);
  if (totalWeight <= 0) return;

  const timeline: Array<{ startFrac: number; endFrac: number; token: SpokenWordToken }> = [];
  let acc = 0;
  for (const tok of tokens) {
    const startFrac = acc / totalWeight;
    acc += tok.weight;
    const endFrac = acc / totalWeight;
    timeline.push({ startFrac, endFrac, token: tok });
  }

  const safeDuration = Math.max(0.25, durationSec);
  let lastIdx = -1;

  const tick = () => {
    if (sessionId !== activeSessionId) {
      clearActiveProgressTimer();
      return;
    }
    const elapsed = Math.max(0, getElapsedSec());
    const progress = Math.min(0.9999, elapsed / safeDuration);
    const idx = timeline.findIndex((item) => progress < item.endFrac);
    const resolvedIdx = idx === -1 ? timeline.length - 1 : idx;
    if (resolvedIdx !== lastIdx) {
      lastIdx = resolvedIdx;
      const tok = timeline[resolvedIdx].token;
      onWord({ start: tok.start, end: tok.end });
    }
  };

  tick();
  activeProgressTimer = setInterval(tick, 45);
}

async function playCloudAudio(
  res: SynthesizeSpeechResponse,
  spokenText: string,
  baseOffset: number,
  rate: number,
  sessionId: number,
  prewarmedCtx?: AudioContext | null,
  onWord?: (range: TextRange | null) => void,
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

    const channelCount =
      typeof audioBuffer.numberOfChannels === 'number' && audioBuffer.numberOfChannels > 0
        ? audioBuffer.numberOfChannels
        : 1;
    const frameSize = Math.max(256, Math.round((audioBuffer.sampleRate || 24_000) * 0.05));
    for (let ch = 0; ch < channelCount; ch += 1) {
      const channelData = audioBuffer.getChannelData(ch);
      if (channelData && channelData.length > 0) {
        normalizeSpeechBuffer(channelData, {
          targetRms: 0.36,
          maxGain: 6,
          knee: 0.68,
          ceiling: 0.95,
          frameSize,
        });
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    const initialRate = clampTtsRate(rate);
    if (source.playbackRate) {
      source.playbackRate.value = initialRate;
    }
    if (typeof ctx.createGain === 'function' && typeof ctx.createDynamicsCompressor === 'function') {
      const boostGain = ctx.createGain();
      boostGain.gain.value = 1.45;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;
      source.connect(boostGain);
      boostGain.connect(compressor);
      compressor.connect(ctx.destination);
      activeGainNode = boostGain;
      activeCompressorNode = compressor;
    } else {
      source.connect(ctx.destination);
    }
    activeAudioSource = source;

    const startAudioTime = ctx.currentTime ?? 0;
    activePlaybackRate = initialRate;
    accumulatedAudioScaledSec = 0;
    lastAudioTimeSec = startAudioTime;

    const estDuration =
      typeof audioBuffer.duration === 'number' && audioBuffer.duration > 0
        ? audioBuffer.duration
        : Math.max(0.6, tokenizeSpokenWords(spokenText).length * 0.42);

    startTimedWordProgression(
      spokenText,
      baseOffset,
      estDuration,
      () => {
        const now = ctx.currentTime ?? lastAudioTimeSec;
        return accumulatedAudioScaledSec + Math.max(0, now - lastAudioTimeSec) * activePlaybackRate;
      },
      sessionId,
      onWord,
    );

    source.onended = () => {
      if (sessionId !== activeSessionId) return;
      stopWebAudioPlayback();
      onWord?.(null);
      onEnd?.();
    };

    source.start(0);
    return true;
  } catch (err) {
    stopWebAudioPlayback();
    onWord?.(null);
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
  rate?: number;
  startOffset?: number;
  synthesizeCloud?: CloudTtsSynthesizer;
  onWord?: (range: TextRange | null) => void;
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
  rawSlice: string,
  baseOffset: number,
  cleaned: string,
  bcp47: string,
  rate: number,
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
      rawSlice,
      baseOffset,
      rate,
      sessionId,
      prewarmedCtx,
      options.onWord,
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
  const safeStartOffset = Math.max(0, Math.min(options.startOffset ?? 0, options.text.length));
  const rawSlice = options.text.slice(safeStartOffset);
  const leadingOffset = safeStartOffset + (rawSlice.length - rawSlice.trimStart().length);
  const cleaned = rawSlice.trim();
  const rate = clampTtsRate(options.rate);
  if (!cleaned) {
    options.onWord?.(null);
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
  activeClearOnStop = () => options.onWord?.(null);

  if (prewarmedCtx) {
    activeAudioCtx = prewarmedCtx;
  }
  const bcp47 = resolveTtsLanguage(options.language, cleaned);

  if (Capacitor.isNativePlatform()) {
    const useAndroidBoostedTts = Capacitor.getPlatform() === 'android';
    if (useAndroidBoostedTts) {
      let boostedSupported = true;
      try {
        const check = await NativeTts.isLanguageSupported({ lang: bcp47 });
        boostedSupported = check.supported;
      } catch {
        boostedSupported = false;
      }

      if (boostedSupported) {
        let receivedRange = false;
        let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          try {
            activeRangeListener = await NativeTts.addListener('speechRangeStart', (info) => {
              if (sessionId !== activeSessionId) return;
              receivedRange = true;
              if (fallbackTimer !== null) {
                clearTimeout(fallbackTimer);
                fallbackTimer = null;
              }
              clearActiveProgressTimer();
              const start = Math.max(0, info.start) + leadingOffset;
              const end = Math.max(start + 1, info.end + leadingOffset);
              options.onWord?.({ start, end });
            });
          } catch {
            activeRangeListener = null;
          }

          const nativeTokens = tokenizeSpokenWords(cleaned, leadingOffset);
          if (nativeTokens.length > 0 && options.onWord) {
            fallbackTimer = setTimeout(() => {
              if (sessionId !== activeSessionId || receivedRange) return;
              const startedAt = Date.now();
              const estDuration = Math.max(0.6, (nativeTokens.length * 0.42) / rate);
              startTimedWordProgression(
                cleaned,
                leadingOffset,
                estDuration,
                () => (Date.now() - startedAt) / 1000,
                sessionId,
                options.onWord,
              );
            }, 350);
          }

          await NativeTts.speak({
            text: cleaned,
            lang: bcp47,
            rate,
            pitch: 1.0,
            volume: 1.0,
            gainMb: 1200,
          });

          if (sessionId === activeSessionId) {
            options.onWord?.(null);
            options.onEnd?.();
          }
          return;
        } catch {
          // Fall through cleanly to community TTS plugin / cloud TTS if NativeTts is unavailable.
        } finally {
          if (fallbackTimer !== null) clearTimeout(fallbackTimer);
          clearActiveProgressTimer();
          if (activeRangeListener) {
            const handle = activeRangeListener;
            activeRangeListener = null;
            await handle.remove().catch(() => undefined);
          }
        }
      }
    }

    let nativeSupported = true;
    try {
      const check = await TextToSpeech.isLanguageSupported({ lang: bcp47 });
      nativeSupported = check.supported;
    } catch {
      nativeSupported = true;
    }

    if (nativeSupported) {
      let receivedNativeRange = false;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        try {
          activeRangeListener = await TextToSpeech.addListener('onRangeStart', (info) => {
            if (sessionId !== activeSessionId) return;
            receivedNativeRange = true;
            if (fallbackTimer !== null) {
              clearTimeout(fallbackTimer);
              fallbackTimer = null;
            }
            clearActiveProgressTimer();
            const start = Math.max(0, info.start) + leadingOffset;
            const end = Math.max(start + 1, info.end + leadingOffset);
            options.onWord?.({ start, end });
          });
        } catch {
          activeRangeListener = null;
        }

        const nativeTokens = tokenizeSpokenWords(cleaned, leadingOffset);
        if (nativeTokens.length > 0 && options.onWord) {
          fallbackTimer = setTimeout(() => {
            if (sessionId !== activeSessionId || receivedNativeRange) return;
            const startedAt = Date.now();
            const estDuration = Math.max(0.6, (nativeTokens.length * 0.42) / rate);
            startTimedWordProgression(
              cleaned,
              leadingOffset,
              estDuration,
              () => (Date.now() - startedAt) / 1000,
              sessionId,
              options.onWord,
            );
          }, 350);
        }

        await TextToSpeech.speak({
          text: cleaned,
          lang: bcp47,
          rate,
          pitch: 1.0,
          volume: 1.0,
          category: 'playback',
        });

        if (sessionId === activeSessionId) {
          options.onWord?.(null);
          options.onEnd?.();
        }
        return;
      } catch {
        // Fall through to cloud TTS if native engine fails for this language.
      } finally {
        if (fallbackTimer !== null) clearTimeout(fallbackTimer);
        clearActiveProgressTimer();
        if (activeRangeListener) {
          const handle = activeRangeListener;
          activeRangeListener = null;
          await handle.remove().catch(() => undefined);
        }
      }
    }

    const cloud = await tryCloudFallback(
      options,
      rawSlice,
      safeStartOffset,
      cleaned,
      bcp47,
      rate,
      sessionId,
      prewarmedCtx,
    );
    if (cloud.handled) return;
    stopWebAudioPlayback();
    options.onWord?.(null);
    if (sessionId === activeSessionId) {
      options.onError?.(
        cloud.errorMessage ??
          `No native voice installed for ${bcp47}. Install the language voice pack on your device or configure a Gemini/OpenAI API key in Settings.`,
      );
    }
    return;
  }

  if (!isTtsSupported()) {
    const cloud = await tryCloudFallback(
      options,
      rawSlice,
      safeStartOffset,
      cleaned,
      bcp47,
      rate,
      sessionId,
      prewarmedCtx,
    );
    if (cloud.handled) return;
    stopWebAudioPlayback();
    options.onWord?.(null);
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
    const cloud = await tryCloudFallback(
      options,
      rawSlice,
      safeStartOffset,
      cleaned,
      bcp47,
      rate,
      sessionId,
      prewarmedCtx,
    );
    if (cloud.handled) return;
    stopWebAudioPlayback();
    if (voices.length > 0 || cloud.errorMessage) {
      options.onWord?.(null);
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

  const chunks = splitTextForSpeechWithOffsets(rawSlice).map((c) => ({
    text: c.text,
    start: safeStartOffset + c.start,
    end: safeStartOffset + c.end,
  }));

  const speakChunk = (index: number): void => {
    if (sessionId !== activeSessionId) return;
    if (index >= chunks.length) {
      clearActiveProgressTimer();
      options.onWord?.(null);
      options.onEnd?.();
      return;
    }

    const chunk = chunks[index];
    const utterance = new SpeechSynthesisUtterance(chunk.text);
    utterance.lang = bcp47;
    utterance.rate = rate;
    utterance.volume = 1;
    if (voice) {
      utterance.voice = voice;
    }

    let gotBoundary = false;
    let boundaryFallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const chunkTokens = tokenizeSpokenWords(chunk.text, chunk.start);

    if (chunkTokens.length > 0 && options.onWord) {
      options.onWord({ start: chunkTokens[0].start, end: chunkTokens[0].end });
      boundaryFallbackTimer = setTimeout(() => {
        if (sessionId !== activeSessionId || gotBoundary) return;
        const startedAt = Date.now();
        const estDuration = Math.max(0.5, (chunkTokens.length * 0.42) / rate);
        startTimedWordProgression(
          chunk.text,
          chunk.start,
          estDuration,
          () => (Date.now() - startedAt) / 1000,
          sessionId,
          options.onWord,
        );
      }, 400);
    }

    utterance.onboundary = (event) => {
      if (sessionId !== activeSessionId) return;
      if (event.name && event.name !== 'word') return;
      if (typeof event.charIndex !== 'number') return;
      gotBoundary = true;
      if (boundaryFallbackTimer !== null) {
        clearTimeout(boundaryFallbackTimer);
        boundaryFallbackTimer = null;
      }
      clearActiveProgressTimer();
      const range = resolveWordRangeAtIndex(
        chunk.text,
        event.charIndex,
        event.charLength ?? 0,
        chunk.start,
      );
      if (range) {
        options.onWord?.(range);
      }
    };

    utterance.onend = () => {
      if (boundaryFallbackTimer !== null) clearTimeout(boundaryFallbackTimer);
      clearActiveProgressTimer();
      if (sessionId !== activeSessionId) return;
      speakChunk(index + 1);
    };

    utterance.onerror = (event) => {
      if (boundaryFallbackTimer !== null) clearTimeout(boundaryFallbackTimer);
      clearActiveProgressTimer();
      if (sessionId !== activeSessionId) return;
      if (event.error === 'interrupted' || event.error === 'canceled') {
        options.onWord?.(null);
        options.onEnd?.();
        return;
      }
      // If local Web SpeechSynthesis fails, try cloud neural TTS before surfacing an error.
      void tryCloudFallback(
        options,
        rawSlice,
        safeStartOffset,
        cleaned,
        bcp47,
        rate,
        sessionId,
        prewarmedCtx,
      ).then((cloud) => {
        if (cloud.handled || sessionId !== activeSessionId) return;
        options.onWord?.(null);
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
