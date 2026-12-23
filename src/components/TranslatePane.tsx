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
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { getUiStrings, type UiStrings } from '../shared/i18n';
import {
  resolveTextPresentation,
  supportsAutoDetectTranslation,
  TRANSLATE_LANGUAGES,
  TRANSLATE_TARGET_LANGUAGES,
} from '../shared/languages';
import { getTranslateProvider } from '../shared/providerRegistry';
import { applySpokenHighlight, type TextRange } from '../shared/textEngine';
import type { ProviderError, TranslateProviderId } from '../shared/types';
import { type RecordedAudioPayload } from '../utils/audioRecorder';
import {
  appendDictatedText,
  startUnifiedDictation,
  type ActiveDictationSession,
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
  onSwapLanguages: () => void;
  onTranslate: () => void;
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
  const [speakingTarget, setSpeakingTarget] = useState<'source' | 'output' | null>(null);
  const [spokenState, setSpokenState] = useState<{
    target: 'source' | 'output';
    range: TextRange;
  } | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const replaceTimerRef = useRef<number | null>(null);
  const recordingRef = useRef<ActiveDictationSession | null>(null);
  const latestSourceTextRef = useRef(sourceText);
  latestSourceTextRef.current = sourceText;
  const sourceTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const sourceBackdropRef = useRef<HTMLDivElement | null>(null);
  const outputTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const outputBackdropRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (replaceTimerRef.current !== null) window.clearTimeout(replaceTimerRef.current);
      recordingRef.current?.cancel();
      void stopSpeaking();
    };
  }, []);

  const handleToggleDictate = async () => {
    if (!onTranscribeAudio) return;
    setSttError(null);

    if (isDictating && recordingRef.current) {
      setIsDictating(false);
      setIsTranscribing(true);
      try {
        const spoken = await recordingRef.current.stop();
        recordingRef.current = null;
        if (spoken.trim()) {
          onChangeSourceText(appendDictatedText(latestSourceTextRef.current, spoken));
        }
      } catch (err) {
        recordingRef.current = null;
        setSttError(err instanceof Error ? err.message : 'Failed to process microphone audio.');
      } finally {
        setIsTranscribing(false);
      }
      return;
    }

    try {
      const active = await startUnifiedDictation({
        language: sourceLang,
        offlineOnly,
        requiredAudioFormat,
        onTranscribeAudio,
        onAutoResult: (spoken) => {
          recordingRef.current = null;
          setIsDictating(false);
          if (spoken.trim()) {
            onChangeSourceText(appendDictatedText(latestSourceTextRef.current, spoken));
          }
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
    window.visualViewport?.addEventListener('resize', syncHeights);
    return () => {
      window.removeEventListener('resize', syncHeights);
      window.visualViewport?.removeEventListener('resize', syncHeights);
    };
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
                <button
                  type="button"
                  className={`btn btn-ghost btn-xs btn-dictate ${isDictating ? 'recording' : ''}`}
                  onClick={() => void handleToggleDictate()}
                  disabled={isTranscribing}
                  aria-label={isDictating ? 'Stop translation dictation' : 'Dictate source text'}
                >
                  {isTranscribing ? (
                    <>
                      <Loader2 size={13} className="spin" aria-hidden="true" />
                      <span>{t.transcribing}</span>
                    </>
                  ) : isDictating ? (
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
                onClick={() => (onClear ? onClear() : onChangeSourceText(''))}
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
              className="translate-textarea"
              dir={sourcePresentation.dir}
              lang={sourcePresentation.lang}
              placeholder={t.translatePlaceholder}
              value={sourceText}
              onChange={(e) => onChangeSourceText(e.target.value)}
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
            <button
              type="button"
              className="btn btn-primary"
              onClick={onTranslate}
              disabled={isTranslating}
            >
              {isTranslating ? (
                <>
                  <Loader2 size={16} className="spin" aria-hidden="true" />
                  <span>{t.translating}</span>
                </>
              ) : (
                <>
                  <Globe2 size={16} aria-hidden="true" />
                  <span>{t.translateAction}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="translate-box">
          <div className="translate-box-header">
            <span className="box-label">
              {t.translatedOutput}
              {detectedSourceLang ? ` (${detectedSourceLang})` : ''}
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
          ) : isTranslating ? (
            <div className="translate-state state-loading" role="status">
              <Loader2 size={20} className="spin" aria-hidden="true" />
              <p>{t.translating} ({providerMeta.label})</p>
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
