import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Globe2,
  Loader2,
  Mic,
  Radio,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { getUiStrings, type UiStrings } from '../shared/i18n';
import { resolveLiveConversationDirection } from '../shared/languageDetection';
import {
  resolveTextPresentation,
  supportsAutoDetectTranslation,
  TRANSLATE_LANGUAGES,
  TRANSLATE_TARGET_LANGUAGES,
} from '../shared/languages';
import { handleListAutoFormatEnter } from '../shared/listAutoFormat';
import { getTranslateProvider } from '../shared/providerRegistry';
import { applySpokenHighlight, type TextRange } from '../shared/textEngine';
import type { ProviderError, TranslateProviderId } from '../shared/types';
import { type RecordedAudioPayload } from '../utils/audioRecorder';
import {
  insertDictatedTextAtSelection,
  resolveSelectionForInsertion,
  startUnifiedDictation,
  waitForSpeechActivity,
  type ActiveDictationSession,
  type TextareaSelectionSnapshot,
} from '../utils/nativeDictation';
import { copyToClipboard } from '../utils/clipboard';
import { syncTextareaAutoHeight } from '../utils/textareaAutoSize';
import {
  clampTtsRate,
  scrollSpokenWordIntoView,
  setActiveSpeechRate,
  speakText,
  stopSpeaking,
  TTS_SPEED_OPTIONS,
  type CloudTtsSynthesizer,
} from '../utils/textToSpeech';

export interface TranslatePaneProps {
  editorText: string;
  sourceText: string;
  onChangeSourceText: (text: string) => void;
  sourceLang: string;
  targetLang: string;
  onChangeSourceLang: (code: string) => void;
  onChangeTargetLang: (code: string) => void;
  onChangeLanguagePair?: (sourceLang: string, targetLang: string) => void;
  onSwapLanguages: () => void;
  onTranslate: (
    overrideText?: string,
    overrideLangs?: { sourceLang?: string; targetLang?: string },
  ) => Promise<string | null> | void;
  isTranslating: boolean;
  translatedText: string;
  alternatives: string[];
  detectedSourceLang: string | null;
  attribution: string | null;
  translateError: ProviderError | null;
  translateProviderId: TranslateProviderId;
  offlineOnly: boolean;
  onReplaceEditorText: (newText: string) => void;
  onClear?: () => void;
  onOpenSettings: () => void;
  uiStrings?: UiStrings;
  requiredAudioFormat?: 'encoded' | 'pcm16k' | 'both';
  onTranscribeAudio?: (
    payload: RecordedAudioPayload,
    options?: { language?: string },
  ) => Promise<{ ok: boolean; text?: string; errorMessage?: string }>;
  onSynthesizeSpeech?: CloudTtsSynthesizer;
  ttsRate?: number;
  onChangeTtsRate?: (rate: number) => void;
}

export const TranslatePane: React.FC<TranslatePaneProps> = ({
  editorText,
  sourceText,
  onChangeSourceText,
  sourceLang,
  targetLang,
  onChangeSourceLang,
  onChangeTargetLang,
  onChangeLanguagePair,
  onSwapLanguages,
  onTranslate,
  isTranslating,
  translatedText,
  alternatives,
  detectedSourceLang,
  attribution,
  translateError,
  translateProviderId,
  offlineOnly,
  onReplaceEditorText,
  onClear,
  onOpenSettings,
  uiStrings,
  requiredAudioFormat,
  onTranscribeAudio,
  onSynthesizeSpeech,
  ttsRate,
  onChangeTtsRate,
}) => {
  const t = uiStrings ?? getUiStrings('en');
  const effectiveRate = clampTtsRate(ttsRate);
  const [copiedOutput, setCopiedOutput] = useState(false);
  const [replacedNotice, setReplacedNotice] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isLiveConversation, setIsLiveConversation] = useState(false);
  const [livePhase, setLivePhase] = useState<
    'listening' | 'translating' | 'speaking' | 'waiting' | null
  >(null);
  const [speakingTarget, setSpeakingTarget] = useState<'source' | 'output' | null>(null);
  const [spokenState, setSpokenState] = useState<{
    target: 'source' | 'output';
    range: TextRange;
  } | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const replaceTimerRef = useRef<number | null>(null);
  const recordingRef = useRef<ActiveDictationSession | null>(null);
  const liveLoopIdRef = useRef(0);
  const liveAbortRef = useRef<AbortController | null>(null);
  const liveTurnReleaseRef = useRef<(() => void) | null>(null);
  const latestSourceTextRef = useRef(sourceText);
  latestSourceTextRef.current = sourceText;
  const sourceLangRef = useRef(sourceLang);
  const targetLangRef = useRef(targetLang);
  const prevPropsLangsRef = useRef({ sourceLang, targetLang });
  if (
    prevPropsLangsRef.current.sourceLang !== sourceLang ||
    prevPropsLangsRef.current.targetLang !== targetLang
  ) {
    prevPropsLangsRef.current = { sourceLang, targetLang };
    sourceLangRef.current = sourceLang;
    targetLangRef.current = targetLang;
  }
  const offlineOnlyRef = useRef(offlineOnly);
  offlineOnlyRef.current = offlineOnly;
  const requiredAudioFormatRef = useRef(requiredAudioFormat);
  requiredAudioFormatRef.current = requiredAudioFormat;
  const effectiveRateRef = useRef(effectiveRate);
  effectiveRateRef.current = effectiveRate;
  const onTranslateRef = useRef(onTranslate);
  onTranslateRef.current = onTranslate;
  const onChangeSourceLangRef = useRef(onChangeSourceLang);
  onChangeSourceLangRef.current = onChangeSourceLang;
  const onChangeTargetLangRef = useRef(onChangeTargetLang);
  onChangeTargetLangRef.current = onChangeTargetLang;
  const onChangeLanguagePairRef = useRef(onChangeLanguagePair);
  onChangeLanguagePairRef.current = onChangeLanguagePair;
  const translateProviderIdRef = useRef(translateProviderId);
  translateProviderIdRef.current = translateProviderId;
  const lastAutoPeerLangRef = useRef<string | null>(null);
  const onSynthesizeSpeechRef = useRef(onSynthesizeSpeech);
  onSynthesizeSpeechRef.current = onSynthesizeSpeech;
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sourceBackdropRef = useRef<HTMLDivElement | null>(null);
  const outputTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const outputBackdropRef = useRef<HTMLDivElement | null>(null);
  const sourceSelectionRef = useRef<TextareaSelectionSnapshot | null>(null);

  const captureSourceSelection = () => {
    const el = sourceTextareaRef.current;
    if (!el) return;
    if (typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      sourceSelectionRef.current = {
        start: el.selectionStart,
        end: el.selectionEnd,
        text: el.value,
      };
    }
  };

  const applyDictatedToSource = (spoken: string) => {
    if (!spoken.trim()) return;
    const currentText = latestSourceTextRef.current;
    const { start, end } = resolveSelectionForInsertion(
      sourceTextareaRef.current,
      sourceSelectionRef.current,
      currentText,
    );
    const { nextText, nextCursor } = insertDictatedTextAtSelection(
      currentText,
      spoken,
      start,
      end,
    );
    sourceSelectionRef.current = { start: nextCursor, end: nextCursor, text: nextText };
    onChangeSourceText(nextText);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = sourceTextareaRef.current;
        if (
          el &&
          document.activeElement === el &&
          typeof el.setSelectionRange === 'function'
        ) {
          el.setSelectionRange(nextCursor, nextCursor);
        }
      });
    }
  };

  const stopLiveConversation = () => {
    liveLoopIdRef.current += 1;
    liveAbortRef.current?.abort();
    liveAbortRef.current = null;
    liveTurnReleaseRef.current?.();
    liveTurnReleaseRef.current = null;
    recordingRef.current?.cancel();
    recordingRef.current = null;
    lastAutoPeerLangRef.current = null;
    void stopSpeaking();
    setIsLiveConversation(false);
    setLivePhase(null);
    setIsDictating(false);
    setIsTranscribing(false);
    setSpeakingTarget(null);
    setSpokenState(null);
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (replaceTimerRef.current !== null) window.clearTimeout(replaceTimerRef.current);
      liveLoopIdRef.current += 1;
      liveAbortRef.current?.abort();
      liveTurnReleaseRef.current?.();
      recordingRef.current?.cancel();
      void stopSpeaking();
    };
  }, []);

  const captureLiveTurn = (
    loopId: number,
  ): Promise<{ text: string; sttDetectedLang?: string }> =>
    new Promise<{ text: string; sttDetectedLang?: string }>(async (resolve, reject) => {
      if (!onTranscribeAudio) {
        reject(new Error('Speech dictation is unavailable.'));
        return;
      }

      let settled = false;
      let pausePending = false;
      let sttDetectedLang: string | undefined;
      let session: ActiveDictationSession | null = null;

      const done = (text: string) => {
        if (settled) return;
        settled = true;
        liveTurnReleaseRef.current = null;
        recordingRef.current = null;
        setIsDictating(false);
        setIsTranscribing(false);
        resolve({ text, sttDetectedLang });
      };

      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        liveTurnReleaseRef.current = null;
        recordingRef.current = null;
        setIsDictating(false);
        setIsTranscribing(false);
        reject(new Error(message));
      };

      const triggerPauseStop = (activeSession: ActiveDictationSession) => {
        if (settled || liveLoopIdRef.current !== loopId) return;
        setIsDictating(false);
        setIsTranscribing(true);
        void activeSession
          .stop()
          .then(done)
          .catch((err) => {
            const msg = err instanceof Error ? err.message : 'Speech transcription failed.';
            if (/no clear speech/i.test(msg)) {
              done('');
            } else {
              fail(msg);
            }
          });
      };

      liveTurnReleaseRef.current = () => done('');

      try {
        const currentSource = sourceLangRef.current;
        const currentTarget = targetLangRef.current;
        const hasExplicitPair =
          currentSource !== 'auto' &&
          currentTarget !== 'auto' &&
          currentSource.toLowerCase() !== currentTarget.toLowerCase();

        session = await startUnifiedDictation({
          language: currentSource,
          alternateLanguages: hasExplicitPair
            ? [currentTarget]
            : currentSource === 'auto' && currentTarget !== 'auto'
              ? [currentTarget]
              : undefined,
          sttLanguageOverride: hasExplicitPair ? 'auto' : currentSource,
          offlineOnly: offlineOnlyRef.current,
          requiredAudioFormat: requiredAudioFormatRef.current,
          pauseSilenceMs: 3000,
          onDetectedLanguage: (lang) => {
            sttDetectedLang = lang;
          },
          onTranscribeAudio,
          onSpeechPause: () => {
            if (settled || liveLoopIdRef.current !== loopId) return;
            if (!session) {
              pausePending = true;
              return;
            }
            triggerPauseStop(session);
          },
          onAutoResult: (text) => done(text),
          onAutoError: (msg, code) => {
            if (
              code === 'no_speech' ||
              code === 'server_disconnected' ||
              code === 'busy' ||
              /no clear speech|disconnected|busy/i.test(msg)
            ) {
              done('');
            } else {
              fail(msg);
            }
          },
        });

        if (liveLoopIdRef.current !== loopId) {
          session.cancel();
          done('');
          return;
        }
        recordingRef.current = session;
        setIsDictating(true);
        if (pausePending && !settled) {
          triggerPauseStop(session);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not access microphone.';
        fail(msg);
      }
    });

  const speakTranslatedForLive = (
    translated: string,
    loopId: number,
    language?: string,
  ): Promise<void> =>
    new Promise<void>((resolve) => {
      setSpeakingTarget('output');
      setSpokenState(null);
      void speakText({
        text: translated,
        language: language ?? targetLangRef.current,
        rate: effectiveRateRef.current,
        synthesizeCloud: onSynthesizeSpeechRef.current,
        onWord: (range) => {
          if (liveLoopIdRef.current !== loopId) return;
          setSpokenState(range ? { target: 'output', range } : null);
        },
        onEnd: () => {
          setSpeakingTarget((prev) => (prev === 'output' ? null : prev));
          setSpokenState((prev) => (prev?.target === 'output' ? null : prev));
          resolve();
        },
        onError: (msg) => {
          setSpeakingTarget((prev) => (prev === 'output' ? null : prev));
          setSpokenState((prev) => (prev?.target === 'output' ? null : prev));
          if (liveLoopIdRef.current === loopId) {
            setSttError(msg);
          }
          resolve();
        },
      });
    });

  const handleToggleLiveConversation = async () => {
    if (!onTranscribeAudio) return;
    if (isLiveConversation) {
      stopLiveConversation();
      return;
    }

    stopLiveConversation();
    sourceLangRef.current = sourceLang;
    targetLangRef.current = targetLang;
    const loopId = ++liveLoopIdRef.current;
    lastAutoPeerLangRef.current = null;
    setIsLiveConversation(true);
    setSttError(null);

    try {
      let emptyRecoveries = 0;
      while (liveLoopIdRef.current === loopId) {
        setLivePhase('listening');
        const turn = await captureLiveTurn(loopId);
        if (liveLoopIdRef.current !== loopId) break;

        const spoken = turn.text.trim();
        if (spoken) {
          emptyRecoveries = 0;
          const direction = resolveLiveConversationDirection({
            spokenText: spoken,
            sourceLang: sourceLangRef.current,
            targetLang: targetLangRef.current,
            lastPeerLang: lastAutoPeerLangRef.current,
            sttDetectedLang: turn.sttDetectedLang,
          });
          lastAutoPeerLangRef.current = direction.nextLastPeerLang;

          if (direction.switched) {
            sourceLangRef.current = direction.sourceLang;
            targetLangRef.current = direction.targetLang;
            if (onChangeLanguagePairRef.current) {
              onChangeLanguagePairRef.current(direction.sourceLang, direction.targetLang);
            } else {
              onChangeSourceLangRef.current(direction.sourceLang);
              onChangeTargetLangRef.current(direction.targetLang);
            }
          }

          onChangeSourceText(spoken);
          setLivePhase('translating');
          const translateSource =
            direction.sourceLang === 'auto' &&
            direction.detectedLang &&
            !supportsAutoDetectTranslation(translateProviderIdRef.current)
              ? direction.detectedLang
              : direction.sourceLang;
          const translated = await (direction.switched || translateSource !== direction.sourceLang
            ? onTranslateRef.current(spoken, {
                sourceLang: translateSource,
                targetLang: direction.targetLang,
              })
            : onTranslateRef.current(spoken));
          if (liveLoopIdRef.current !== loopId) break;

          if (typeof translated === 'string' && translated.trim()) {
            setLivePhase('speaking');
            await speakTranslatedForLive(translated.trim(), loopId, direction.targetLang);
            if (liveLoopIdRef.current !== loopId) break;
            await new Promise((r) => setTimeout(r, 350));
            if (liveLoopIdRef.current !== loopId) break;
          }
        } else {
          emptyRecoveries += 1;
          if (emptyRecoveries >= 4) {
            throw new Error('Speech recognition timed out or disconnected repeatedly.');
          }
          await new Promise((r) => setTimeout(r, 350));
          if (liveLoopIdRef.current !== loopId) break;
        }

        setLivePhase('waiting');
        const ac = new AbortController();
        liveAbortRef.current = ac;
        const speechDetected = await waitForSpeechActivity({ signal: ac.signal });
        liveAbortRef.current = null;
        if (!speechDetected || liveLoopIdRef.current !== loopId) break;
        emptyRecoveries = 0;
      }
    } catch (err) {
      if (liveLoopIdRef.current === loopId) {
        setSttError(err instanceof Error ? err.message : 'Live conversation stopped.');
      }
    } finally {
      if (liveLoopIdRef.current === loopId) {
        setIsLiveConversation(false);
        setLivePhase(null);
        setIsDictating(false);
        setIsTranscribing(false);
      }
    }
  };

  const handleToggleDictate = async () => {
    if (!onTranscribeAudio) return;
    if (isLiveConversation) {
      stopLiveConversation();
    }
    setSttError(null);

    if (isDictating && recordingRef.current) {
      setIsDictating(false);
      setIsTranscribing(true);
      try {
        const spoken = await recordingRef.current.stop();
        recordingRef.current = null;
        applyDictatedToSource(spoken);
      } catch (err) {
        recordingRef.current = null;
        setSttError(err instanceof Error ? err.message : 'Failed to process microphone audio.');
      } finally {
        setIsTranscribing(false);
      }
      return;
    }

    captureSourceSelection();
    try {
      const active = await startUnifiedDictation({
        language: sourceLang,
        offlineOnly,
        requiredAudioFormat,
        onTranscribeAudio,
        onAutoResult: (spoken) => {
          recordingRef.current = null;
          setIsDictating(false);
          applyDictatedToSource(spoken);
        },
        onAutoError: (msg) => {
          recordingRef.current = null;
          setIsDictating(false);
          setSttError(msg);
        },
      });
      recordingRef.current = active;
      setIsDictating(true);
    } catch (err) {
      setSttError(err instanceof Error ? err.message : 'Could not access microphone.');
    }
  };

  const startSpeakingTarget = async (
    which: 'source' | 'output',
    rateToUse: number,
    startOffset = 0,
  ) => {
    const content = which === 'source' ? sourceText : translatedText;
    const lang = which === 'source' ? sourceLang : targetLang;
    if (!content.trim()) return;

    setSpeakingTarget(which);
    if (startOffset === 0) {
      setSpokenState(null);
    }
    await speakText({
      text: content,
      language: lang,
      rate: rateToUse,
      startOffset,
      synthesizeCloud: onSynthesizeSpeech,
      onWord: (range) => {
        setSpokenState(range ? { target: which, range } : null);
      },
      onEnd: () => {
        setSpeakingTarget((prev) => (prev === which ? null : prev));
        setSpokenState((prev) => (prev?.target === which ? null : prev));
      },
      onError: (msg) => {
        setSpeakingTarget((prev) => (prev === which ? null : prev));
        setSpokenState((prev) => (prev?.target === which ? null : prev));
        setSttError(msg);
      },
    });
  };

  const handleToggleSpeak = async (which: 'source' | 'output') => {
    setSttError(null);
    if (speakingTarget === which) {
      setSpeakingTarget(null);
      setSpokenState(null);
      await stopSpeaking();
      return;
    }
    await startSpeakingTarget(which, effectiveRate);
  };

  const handleChangeSpeed = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextRate = clampTtsRate(Number(e.target.value));
    onChangeTtsRate?.(nextRate);
    if (speakingTarget && !setActiveSpeechRate(nextRate)) {
      const resumeOffset =
        spokenState?.target === speakingTarget ? spokenState.range.start : 0;
      void startSpeakingTarget(speakingTarget, nextRate, resumeOffset);
    }
  };

  const supportsAuto = supportsAutoDetectTranslation(translateProviderId);
  const transDesc = getTranslateProvider(translateProviderId);
  const sourcePresentation = resolveTextPresentation(sourceLang, sourceText);
  const outputPresentation = resolveTextPresentation(targetLang, translatedText);

  const sourceBackdropSegments = useMemo(
    () =>
      applySpokenHighlight(
        [{ kind: 'plain', text: sourceText, start: 0, end: sourceText.length }],
        spokenState?.target === 'source' ? spokenState.range : null,
      ),
    [sourceText, spokenState],
  );

  const outputBackdropSegments = useMemo(
    () =>
      applySpokenHighlight(
        [{ kind: 'plain', text: translatedText, start: 0, end: translatedText.length }],
        spokenState?.target === 'output' ? spokenState.range : null,
      ),
    [translatedText, spokenState],
  );

  useEffect(() => {
    if (spokenState?.target === 'source') {
      scrollSpokenWordIntoView(sourceTextareaRef.current, sourceBackdropRef.current);
    } else if (spokenState?.target === 'output') {
      scrollSpokenWordIntoView(outputTextareaRef.current, outputBackdropRef.current);
    }
  }, [spokenState]);

  useEffect(() => {
    const syncHeights = () => {
      syncTextareaAutoHeight(sourceTextareaRef.current);
      syncTextareaAutoHeight(outputTextareaRef.current);
    };
    syncHeights();
    window.addEventListener('resize', syncHeights);
    return () => window.removeEventListener('resize', syncHeights);
  }, [sourceText, translatedText, isTranslating, translateError]);
  const providerMeta = {
    label: transDesc.shortLabel,
    external: !transDesc.alwaysLocal && !transDesc.requiresLocalOllama,
  };

  const handleCopyOutput = async () => {
    if (!translatedText) return;
    const ok = await copyToClipboard(translatedText);
    setCopiedOutput(ok);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (ok) {
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedOutput(false);
        copyTimerRef.current = null;
      }, 1800);
    }
  };

  const handleReplaceEditor = () => {
    if (!translatedText) return;
    onReplaceEditorText(translatedText);
    setReplacedNotice(true);
    if (replaceTimerRef.current !== null) {
      window.clearTimeout(replaceTimerRef.current);
    }
    replaceTimerRef.current = window.setTimeout(() => {
      setReplacedNotice(false);
      replaceTimerRef.current = null;
    }, 2000);
  };

  return (
    <section className="translate-pane" aria-label="Translation workspace">
      <div className="translate-header">
        <div>
          <h2 className="translate-title">{t.translationHeading}</h2>
          <p className="translate-subtitle">{t.translationSubtitle}</p>
        </div>

        <div className="translate-lang-bar">
          <label className="inline-field" htmlFor="translate-source-lang">
            <span className="field-label-sm">{t.fromLabel}</span>
            <select
              id="translate-source-lang"
              aria-label="Source language"
              className="select-control"
              value={sourceLang}
              onChange={(e) => onChangeSourceLang(e.target.value)}
            >
              {TRANSLATE_LANGUAGES.map((lang) => (
                <option
                  key={lang.code}
                  value={lang.code}
                  disabled={lang.code === 'auto' && !supportsAuto}
                >
                  {lang.code === 'auto' && !supportsAuto
                    ? `${lang.name} (not supported by MyMemory)`
                    : lang.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onSwapLanguages}
            disabled={sourceLang === 'auto'}
            title={
              sourceLang === 'auto'
                ? 'Choose a specific source language before swapping'
                : 'Swap source and target languages'
            }
            aria-label="Swap languages"
          >
            <ArrowLeftRight size={16} aria-hidden="true" />
          </button>

          <label className="inline-field" htmlFor="translate-target-lang">
            <span className="field-label-sm">{t.toLabel}</span>
            <select
              id="translate-target-lang"
              aria-label="Target language"
              className="select-control"
              value={targetLang}
              onChange={(e) => onChangeTargetLang(e.target.value)}
            >
              {TRANSLATE_TARGET_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="privacy-strip" role="status">
        <ShieldCheck size={14} aria-hidden="true" />
        {sttError ? (
          <span className="stt-error-text">{sttError}</span>
        ) : isLiveConversation && livePhase ? (
          <span>
            <strong>
              {livePhase === 'listening'
                ? t.listeningSpeech
                : livePhase === 'translating'
                  ? t.translating
                  : livePhase === 'speaking'
                    ? t.readingTranslation
                    : t.waitingSpeech}
            </strong>
          </span>
        ) : !providerMeta.external && translateProviderId !== 'disabled' ? (
          <span>
            <strong>{t.localOnlyLabel}</strong> ({providerMeta.label}).
          </span>
        ) : offlineOnly ? (
          <span>
            <strong>{t.offlineOnlyMode}:</strong> {t.translateOfflineDesc}
          </span>
        ) : translateProviderId === 'disabled' ? (
          <span>
            <strong>{t.translateDisabledTitle}:</strong> {t.translateDisabledDesc}
          </span>
        ) : (
          <span>
            <strong>{providerMeta.label}</strong>
          </span>
        )}
      </div>

      <div className="translate-grid">
        <div className="translate-box">
          <div className="translate-box-header">
            <label htmlFor="translate-source-input" className="box-label">
              {t.sourceText}
            </label>
            <div className="ollama-action-group">
              {onTranscribeAudio && (
                <>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs btn-dictate ${isDictating && !isLiveConversation ? 'recording' : ''}`}
                    onClick={() => void handleToggleDictate()}
                    disabled={isTranscribing || isLiveConversation}
                    aria-label={isDictating ? 'Stop translation dictation' : 'Dictate source text'}
                  >
                    {isTranscribing && !isLiveConversation ? (
                      <>
                        <Loader2 size={13} className="spin" aria-hidden="true" />
                        <span>{t.transcribing}</span>
                      </>
                    ) : isDictating && !isLiveConversation ? (
                      <>
                        <Square size={12} aria-hidden="true" />
                        <span>{t.stop}</span>
                      </>
                    ) : (
                      <>
                        <Mic size={13} aria-hidden="true" />
                        <span>{t.dictate}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-ghost btn-xs btn-live-conversation ${isLiveConversation ? 'active' : ''}`}
                    onClick={() => void handleToggleLiveConversation()}
                    aria-pressed={isLiveConversation}
                    aria-label={isLiveConversation ? t.stopConversation : t.liveConversation}
                  >
                    {isLiveConversation ? (
                      <>
                        <Square size={12} aria-hidden="true" />
                        <span>{t.stopConversation}</span>
                      </>
                    ) : (
                      <>
                        <Radio size={13} aria-hidden="true" />
                        <span>{t.liveConversation}</span>
                      </>
                    )}
                  </button>
                </>
              )}
              <div className="tts-control-group">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs btn-tts ${speakingTarget === 'source' ? 'speaking' : ''}`}
                  onClick={() => void handleToggleSpeak('source')}
                  disabled={!sourceText.trim() && speakingTarget !== 'source'}
                  title={speakingTarget === 'source' ? t.stop : t.readAloud}
                  aria-label={speakingTarget === 'source' ? t.stop : `${t.readAloud} source`}
                >
                  {speakingTarget === 'source' ? (
                    <>
                      <Square size={12} aria-hidden="true" />
                      <span>{t.stop}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 size={13} aria-hidden="true" />
                      <span>{t.readAloud}</span>
                    </>
                  )}
                </button>
                <select
                  className="select-control tts-rate-select tts-rate-compact"
                  value={effectiveRate}
                  onChange={handleChangeSpeed}
                  aria-label={`${t.speechSpeed} source`}
                  title={t.speechSpeed}
                >
                  {TTS_SPEED_OPTIONS.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onChangeSourceText(editorText)}
                disabled={!editorText}
                title="Copy the current text from the main editor into this source box"
              >
                <ArrowDownToLine size={13} aria-hidden="true" />
                <span>{t.pullFromEditor}</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  if (isLiveConversation) stopLiveConversation();
                  if (onClear) {
                    onClear();
                  } else {
                    onChangeSourceText('');
                  }
                }}
                disabled={!sourceText && !translatedText && !translateError}
                title={t.clear}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{t.clear}</span>
              </button>
            </div>
          </div>
          <div className="translate-surface">
            <div
              ref={sourceBackdropRef}
              className="translate-backdrop"
              dir={sourcePresentation.dir}
              lang={sourcePresentation.lang}
              aria-hidden="true"
            >
              {sourceBackdropSegments.map((seg, index) =>
                seg.isSpoken ? (
                  <mark
                    key={`src-spoken-${index}`}
                    data-spoken-word="true"
                    className="backdrop-mark spoken-word"
                  >
                    {seg.text}
                  </mark>
                ) : (
                  <span key={`src-plain-${index}`} className="backdrop-plain">
                    {seg.text}
                  </span>
                ),
              )}
              {sourceText.endsWith('\n') ? '\n' : ''}
            </div>
            <textarea
              ref={sourceTextareaRef}
              id="translate-source-input"
              aria-label="Translation source text"
              rows={2}
              className="translate-textarea"
              dir={sourcePresentation.dir}
              lang={sourcePresentation.lang}
              placeholder={t.translatePlaceholder}
              value={sourceText}
              onChange={(e) => {
                const nextVal = e.target.value;
                sourceSelectionRef.current = {
                  start: e.target.selectionStart ?? nextVal.length,
                  end: e.target.selectionEnd ?? nextVal.length,
                  text: nextVal,
                };
                onChangeSourceText(nextVal);
              }}
              onSelect={captureSourceSelection}
              onClick={captureSourceSelection}
              onKeyUp={captureSourceSelection}
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.ctrlKey &&
                  !e.metaKey &&
                  !e.altKey &&
                  !e.nativeEvent.isComposing
                ) {
                  const el = e.currentTarget;
                  const formatted = handleListAutoFormatEnter(
                    el.value,
                    el.selectionStart ?? el.value.length,
                    el.selectionEnd ?? el.value.length,
                  );
                  if (formatted) {
                    e.preventDefault();
                    sourceSelectionRef.current = {
                      start: formatted.nextCursor,
                      end: formatted.nextCursor,
                      text: formatted.nextText,
                    };
                    onChangeSourceText(formatted.nextText);
                    if (typeof window !== 'undefined') {
                      window.requestAnimationFrame(() => {
                        if (
                          sourceTextareaRef.current &&
                          typeof sourceTextareaRef.current.setSelectionRange === 'function'
                        ) {
                          sourceTextareaRef.current.setSelectionRange(
                            formatted.nextCursor,
                            formatted.nextCursor,
                          );
                        }
                      });
                    }
                  }
                }
              }}
              onScroll={() => {
                if (sourceTextareaRef.current && sourceBackdropRef.current) {
                  sourceBackdropRef.current.scrollTop = sourceTextareaRef.current.scrollTop;
                  sourceBackdropRef.current.scrollLeft = sourceTextareaRef.current.scrollLeft;
                }
              }}
            />
          </div>
          <div className="translate-box-footer">
            <span>{sourceText.length.toLocaleString()} {t.charactersLabel}</span>
          </div>
        </div>

        <div className="translate-box">
          <div className="translate-box-header">
            <span className="box-label">
              {t.translatedOutput}
              {detectedSourceLang ? ` (${detectedSourceLang})` : ''}
              {isTranslating && translatedText && (
                <span className="translating-inline-badge" role="status" aria-live="polite">
                  <Loader2 size={12} className="spin" aria-hidden="true" />
                  <span>{t.translating}</span>
                </span>
              )}
            </span>
            <div className="box-header-actions">
              <div className="tts-control-group">
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs btn-tts ${speakingTarget === 'output' ? 'speaking' : ''}`}
                  onClick={() => void handleToggleSpeak('output')}
                  disabled={!translatedText.trim() && speakingTarget !== 'output'}
                  title={speakingTarget === 'output' ? t.stop : t.readAloud}
                  aria-label={speakingTarget === 'output' ? t.stop : `${t.readAloud} translation`}
                >
                  {speakingTarget === 'output' ? (
                    <>
                      <Square size={12} aria-hidden="true" />
                      <span>{t.stop}</span>
                    </>
                  ) : (
                    <>
                      <Volume2 size={13} aria-hidden="true" />
                      <span>{t.readAloud}</span>
                    </>
                  )}
                </button>
                <select
                  className="select-control tts-rate-select tts-rate-compact"
                  value={effectiveRate}
                  onChange={handleChangeSpeed}
                  aria-label={`${t.speechSpeed} translation`}
                  title={t.speechSpeed}
                >
                  {TTS_SPEED_OPTIONS.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={handleCopyOutput}
                disabled={!translatedText}
                aria-label="Copy translation"
              >
                {copiedOutput ? (
                  <CheckCircle2 size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>{copiedOutput ? t.copied : t.copy}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={handleReplaceEditor}
                disabled={!translatedText}
                title="Explicitly replace the main editor draft with this translation (can be undone)"
              >
                <ArrowUpRight size={13} aria-hidden="true" />
                <span>{replacedNotice ? t.replaced : t.replaceEditorText}</span>
              </button>
            </div>
          </div>

          {translateError ? (
            <div className="translate-state state-error" role="alert">
              <div className="state-icon-row">
                <AlertTriangle size={18} aria-hidden="true" />
                <strong>{t.translateUnavailable}</strong>
              </div>
              <p>{translateError.message}</p>
              {translateError.actionHint && (
                <p className="state-hint">{translateError.actionHint}</p>
              )}
              <div className="state-actions">
                <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenSettings}>
                  <Settings size={13} aria-hidden="true" />
                  <span>{t.openSettings}</span>
                </button>
              </div>
            </div>
          ) : translatedText ? (
            <div className="translate-surface translate-output-surface">
              <div
                ref={outputBackdropRef}
                className="translate-backdrop"
                dir={outputPresentation.dir}
                lang={outputPresentation.lang}
                aria-hidden="true"
              >
                {outputBackdropSegments.map((seg, index) =>
                  seg.isSpoken ? (
                    <mark
                      key={`out-spoken-${index}`}
                      data-spoken-word="true"
                      className="backdrop-mark spoken-word"
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <span key={`out-plain-${index}`} className="backdrop-plain">
                      {seg.text}
                    </span>
                  ),
                )}
                {translatedText.endsWith('\n') ? '\n' : ''}
              </div>
              <textarea
                ref={outputTextareaRef}
                aria-label="Translated output"
                rows={2}
                className="translate-textarea translate-output"
                dir={outputPresentation.dir}
                lang={outputPresentation.lang}
                value={translatedText}
                readOnly
                onScroll={() => {
                  if (outputTextareaRef.current && outputBackdropRef.current) {
                    outputBackdropRef.current.scrollTop = outputTextareaRef.current.scrollTop;
                    outputBackdropRef.current.scrollLeft = outputTextareaRef.current.scrollLeft;
                  }
                }}
              />
            </div>
          ) : isTranslating ? (
            <div className="translate-state state-loading" role="status">
              <Loader2 size={20} className="spin" aria-hidden="true" />
              <p>{t.translating} ({providerMeta.label})</p>
            </div>
          ) : (
            <div className="translate-state state-empty">
              <Globe2 size={20} aria-hidden="true" />
              <p>{t.translateEmptyState}</p>
            </div>
          )}

          {attribution && (
            <div className="translate-box-footer">
              <span className="attribution-text">{attribution}</span>
            </div>
          )}

          {alternatives.length > 0 && (
            <div className="alternatives-strip">
              <span className="alternatives-label">{t.alternativesLabel}</span>
              {alternatives.map((alt, idx) => (
                <span key={idx} className="alternative-chip">
                  {alt}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
