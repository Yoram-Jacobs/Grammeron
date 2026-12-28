import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import {
  startMicrophoneRecording,
  waitForSpeechActivity,
  type ActiveAudioRecording,
  type RecordedAudioPayload,
} from './audioRecorder';
import { resolveSpeechBcp47Tag } from './textToSpeech';

export { waitForSpeechActivity };

export interface NativeSpeechPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  startListening(options: {
    language?: string;
    alternateLanguages?: string[];
    preferOffline?: boolean;
    pauseSilenceMs?: number;
  }): Promise<{ listening: boolean }>;
  stopListening(): Promise<void>;
  cancelListening(): Promise<void>;
  addListener(
    eventName: 'speechResult',
    listenerFunc: (data: { text: string; isFinal?: boolean; detectedLanguage?: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechPartial',
    listenerFunc: (data: { text: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechError',
    listenerFunc: (data: { code: string; message: string }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

export interface ActiveDictationSession {
  stop: () => Promise<string>;
  cancel: () => void;
}

export interface StartDictationOptions {
  language: string;
  alternateLanguages?: string[];
  sttLanguageOverride?: string;
  offlineOnly: boolean;
  requiredAudioFormat?: 'encoded' | 'pcm16k' | 'both';
  pauseSilenceMs?: number;
  onSpeechPause?: () => void;
  onDetectedLanguage?: (language: string) => void;
  onTranscribeAudio: (
    payload: RecordedAudioPayload,
    options?: { language?: string },
  ) => Promise<{ ok: boolean; text?: string; errorMessage?: string }>;
  onAutoResult?: (text: string) => void;
  onAutoError?: (message: string, code?: string) => void;
  nativePlugin?: NativeSpeechPlugin;
  isAndroidNative?: boolean;
}

async function startAndroidNativeDictation(
  plugin: NativeSpeechPlugin,
  options: StartDictationOptions,
): Promise<ActiveDictationSession> {
  const bcp47 = resolveSpeechBcp47Tag(options.language);
  let settled = false;
  let manualStopRequested = false;
  let latestPartial = '';
  let pauseTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners: PluginListenerHandle[] = [];

  const clearPauseTimer = () => {
    if (pauseTimer !== null) {
      clearTimeout(pauseTimer);
      pauseTimer = null;
    }
  };

  const resetPauseTimer = () => {
    clearPauseTimer();
    if (options.pauseSilenceMs && options.pauseSilenceMs > 0 && !settled && !manualStopRequested) {
      pauseTimer = setTimeout(() => {
        if (!settled && !manualStopRequested) {
          options.onSpeechPause?.();
        }
      }, options.pauseSilenceMs);
    }
  };

  const cleanupListeners = async () => {
    clearPauseTimer();
    while (listeners.length > 0) {
      const handle = listeners.pop();
      await handle?.remove().catch(() => undefined);
    }
  };

  let resolveWait!: (text: string) => void;
  let rejectWait!: (err: Error) => void;
  const waitPromise = new Promise<string>((resolve, reject) => {
    resolveWait = resolve;
    rejectWait = reject;
  });

  listeners.push(
    await plugin.addListener('speechPartial', (data) => {
      if (data?.text?.trim()) {
        latestPartial = data.text.trim();
        resetPauseTimer();
      }
    }),
  );

  listeners.push(
    await plugin.addListener('speechResult', (data) => {
      if (settled) return;
      settled = true;
      const finalText = (data?.text ?? latestPartial).trim();
      const detectedLang = data?.detectedLanguage?.trim();
      if (detectedLang) {
        options.onDetectedLanguage?.(detectedLang);
      }
      void cleanupListeners();
      if (manualStopRequested) {
        resolveWait(finalText);
      } else {
        options.onAutoResult?.(finalText);
      }
    }),
  );

  listeners.push(
    await plugin.addListener('speechError', (data) => {
      if (settled) return;
      settled = true;
      const msg = data?.message || 'Android Speech Recognition failed.';
      void cleanupListeners();
      if (manualStopRequested) {
        if (latestPartial) {
          resolveWait(latestPartial);
        } else {
          rejectWait(new Error(msg));
        }
      } else {
        options.onAutoError?.(msg, data?.code);
      }
    }),
  );

  const alternateBcp47 = Array.from(
    new Set(
      (options.alternateLanguages ?? [])
        .map((lang) => resolveSpeechBcp47Tag(lang))
        .filter((tag): tag is string => Boolean(tag) && tag !== bcp47),
    ),
  );

  try {
    await plugin.startListening({
      language: bcp47 ?? '',
      ...(alternateBcp47.length > 0 ? { alternateLanguages: alternateBcp47 } : {}),
      preferOffline: options.offlineOnly,
      ...(options.pauseSilenceMs && options.pauseSilenceMs > 0
        ? { pauseSilenceMs: options.pauseSilenceMs }
        : {}),
    });
  } catch (err) {
    settled = true;
    await cleanupListeners();
    throw err instanceof Error ? err : new Error('Could not start Android Speech Recognition.');
  }

  return {
    stop: async () => {
      clearPauseTimer();
      if (settled) {
        return latestPartial;
      }
      manualStopRequested = true;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        await plugin.stopListening();
        const result = await Promise.race([
          waitPromise,
          new Promise<string>((resolve) => {
            timeoutId = setTimeout(() => {
              if (!settled) {
                settled = true;
                void cleanupListeners();
                resolve(latestPartial);
              }
            }, 2500);
          }),
        ]);
        return result;
      } finally {
        if (timeoutId !== undefined) clearTimeout(timeoutId);
      }
    },
    cancel: () => {
      if (settled) return;
      settled = true;
      void plugin.cancelListening().catch(() => undefined);
      void cleanupListeners();
    },
  };
}

export function appendDictatedText(existing: string, spoken: string): string {
  const clean = spoken.trim();
  if (!clean) return existing;
  const separator = existing.length > 0 && !/\s$/.test(existing) ? ' ' : '';
  return `${existing}${separator}${clean}`;
}

export interface TextareaSelectionSnapshot {
  start: number;
  end: number;
  text: string;
}

export interface DictatedInsertionResult {
  nextText: string;
  nextCursor: number;
}

export function resolveSelectionForInsertion(
  textarea: HTMLTextAreaElement | null,
  tracked: TextareaSelectionSnapshot | null,
  currentText: string,
): { start: number; end: number } {
  if (
    textarea &&
    typeof document !== 'undefined' &&
    document.activeElement === textarea &&
    typeof textarea.selectionStart === 'number' &&
    typeof textarea.selectionEnd === 'number'
  ) {
    return { start: textarea.selectionStart, end: textarea.selectionEnd };
  }
  if (tracked && tracked.text === currentText) {
    return { start: tracked.start, end: tracked.end };
  }
  return { start: currentText.length, end: currentText.length };
}

/**
 * Inserts or replaces dictated speech at `[selectionStart, selectionEnd]`,
 * preserving natural word spacing before surrounding words while avoiding extra
 * spaces before trailing punctuation or inside opening brackets/quotes.
 */
export function insertDictatedTextAtSelection(
  existing: string,
  spoken: string,
  selectionStart?: number,
  selectionEnd?: number,
): DictatedInsertionResult {
  const clean = spoken.trim();
  const safeStart = Math.max(
    0,
    Math.min(selectionStart ?? existing.length, existing.length),
  );
  const safeEnd = Math.max(
    safeStart,
    Math.min(selectionEnd ?? safeStart, existing.length),
  );

  if (!clean) {
    return { nextText: existing, nextCursor: safeEnd };
  }

  const before = existing.slice(0, safeStart);
  const after = existing.slice(safeEnd);

  const needsLeadingSpace =
    before.length > 0 && !/[\s("'\[{«<]$/.test(before);
  const needsTrailingSpace =
    after.length > 0 &&
    !/^[\s.,!?;:…)"'\]}>»።፣፤፥፦፧፨।॥]/.test(after);

  const leading = needsLeadingSpace ? ' ' : '';
  const trailing = needsTrailingSpace ? ' ' : '';
  const nextText = `${before}${leading}${clean}${trailing}${after}`;
  const nextCursor = before.length + leading.length + clean.length;

  return { nextText, nextCursor };
}

/**
 * Starts speech dictation, preferring Android's native SpeechRecognizer when available
 * on Capacitor Android and falling back to microphone recording + Whisper/cloud STT.
 */
export async function startUnifiedDictation(
  options: StartDictationOptions,
): Promise<ActiveDictationSession> {
  const isAndroid =
    options.isAndroidNative ??
    (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android');

  if (isAndroid) {
    const plugin = options.nativePlugin ?? NativeSpeech;
    try {
      const availability = await plugin.isAvailable();
      if (availability?.available) {
        return await startAndroidNativeDictation(plugin, options);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (/permission/i.test(msg)) {
        throw err instanceof Error ? err : new Error(msg);
      }
      // Fall back cleanly to microphone capture if native SpeechRecognizer cannot initialize.
    }
  }

  const active: ActiveAudioRecording = await startMicrophoneRecording({
    format: options.requiredAudioFormat,
    pauseSilenceMs: options.pauseSilenceMs,
    onSpeechPause: options.onSpeechPause,
  });

  return {
    stop: async () => {
      const audio = await active.stop();
      const transcriptionLanguage = options.sttLanguageOverride ?? options.language;
      const res = await options.onTranscribeAudio(audio, {
        language: transcriptionLanguage,
      });
      if (!res.ok) {
        throw new Error(res.errorMessage ?? 'Speech transcription failed.');
      }
      return res.text?.trim() ?? '';
    },
    cancel: () => {
      active.cancel();
    },
  };
}
