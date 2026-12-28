import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Languages,
  Loader2,
  Mic,
  Redo2,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Volume2,
  X,
} from 'lucide-react';
import { getUiStrings, type UiStrings } from '../shared/i18n';
import { isRtlLanguage, resolveTextPresentation } from '../shared/languages';
import { handleListAutoFormatEnter } from '../shared/listAutoFormat';
import { getCheckProvider } from '../shared/providerRegistry';
import {
  applySpokenHighlight,
  buildAnnotatedSegments,
  computeTextStats,
  type TextRange,
} from '../shared/textEngine';
import type { CheckIssue, CheckProviderId, LanguageOption } from '../shared/types';
import { type RecordedAudioPayload } from '../utils/audioRecorder';
import {
  insertDictatedTextAtSelection,
  resolveSelectionForInsertion,
  startUnifiedDictation,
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

export interface EditorPaneProps {
  text: string;
  onChangeText: (nextText: string) => void;
  checkLanguage: string;
  onChangeCheckLanguage: (code: string) => void;
  languages: LanguageOption[];
  issues: CheckIssue[];
  selectedIssueId: string | null;
  onSelectIssue: (issueId: string) => void;
  onAcceptSuggestion?: (issueId: string, replacement: string) => void;
  onDismissIssue?: (issueId: string) => void;
  onCheckText: () => void;
  isChecking: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  onUndo: () => void;
  onRedo: () => void;
  onLoadSample: () => void;
  onClearText: () => void;
  fontSize: 'small' | 'medium' | 'large';
  checkProviderId: CheckProviderId;
  offlineOnly: boolean;
  uiStrings?: UiStrings;
  requiredAudioFormat?: 'encoded' | 'pcm16k' | 'both';
  onTranscribeAudio?: (
    payload: RecordedAudioPayload,
  ) => Promise<{ ok: boolean; text?: string; errorMessage?: string }>;
  onSynthesizeSpeech?: CloudTtsSynthesizer;
  ttsRate?: number;
  onChangeTtsRate?: (rate: number) => void;
}

export const EditorPane: React.FC<EditorPaneProps> = ({
  text,
  onChangeText,
  checkLanguage,
  onChangeCheckLanguage,
  languages,
  issues,
  selectedIssueId,
  onSelectIssue,
  onAcceptSuggestion,
  onDismissIssue,
  onCheckText,
  isChecking,
  canUndo,
  canRedo,
  undoCount,
  onUndo,
  onRedo,
  onLoadSample,
  onClearText,
  fontSize,
  checkProviderId,
  offlineOnly,
  uiStrings,
  requiredAudioFormat,
  onTranscribeAudio,
  onSynthesizeSpeech,
  ttsRate,
  onChangeTtsRate,
}) => {
  const t = uiStrings ?? getUiStrings('en');
  const effectiveRate = clampTtsRate(ttsRate);
  const [copied, setCopied] = useState(false);
  const [showContextPreview, setShowContextPreview] = useState(true);
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [spokenRange, setSpokenRange] = useState<TextRange | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const [hoveredPopover, setHoveredPopover] = useState<{
    issue: CheckIssue;
    top: number;
    left: number;
    placement: 'below' | 'above';
  } | null>(null);

  const editorSurfaceRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recordingRef = useRef<ActiveDictationSession | null>(null);
  const latestTextRef = useRef(text);
  latestTextRef.current = text;
  const selectionRef = useRef<TextareaSelectionSnapshot | null>(null);

  const captureTextareaSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    if (typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      selectionRef.current = {
        start: el.selectionStart,
        end: el.selectionEnd,
        text: el.value,
      };
    }
  };

  const applyDictatedToEditor = (spoken: string) => {
    if (!spoken.trim()) return;
    const currentText = latestTextRef.current;
    const { start, end } = resolveSelectionForInsertion(
      textareaRef.current,
      selectionRef.current,
      currentText,
    );
    const { nextText, nextCursor } = insertDictatedTextAtSelection(
      currentText,
      spoken,
      start,
      end,
    );
    selectionRef.current = { start: nextCursor, end: nextCursor, text: nextText };
    onChangeText(nextText);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        const el = textareaRef.current;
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

  const stats = useMemo(() => computeTextStats(text), [text]);
  const openIssues = useMemo(() => issues.filter((item) => item.status === 'open'), [issues]);
  const segments = useMemo(
    () => buildAnnotatedSegments(text, openIssues, selectedIssueId),
    [text, openIssues, selectedIssueId],
  );
  const backdropSegments = useMemo(
    () => applySpokenHighlight(segments, spokenRange),
    [segments, spokenRange],
  );
  const textPresentation = resolveTextPresentation(checkLanguage, text);
  const isRtl = textPresentation.dir === 'rtl' || isRtlLanguage(checkLanguage);

  useEffect(() => {
    if (spokenRange) {
      scrollSpokenWordIntoView(textareaRef.current, backdropRef.current);
    }
  }, [spokenRange]);

  useEffect(() => {
    const syncHeight = () => syncTextareaAutoHeight(textareaRef.current);
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [text, fontSize]);

  useEffect(() => {
    setHoveredPopover((prev) => {
      if (!prev) return null;
      const updated = openIssues.find((item) => item.id === prev.issue.id);
      return updated ? { ...prev, issue: updated } : null;
    });
  }, [openIssues]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current !== null) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      recordingRef.current?.cancel();
      void stopSpeaking();
    };
  }, []);

  const cancelHoverClose = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const scheduleHoverClose = () => {
    cancelHoverClose();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHoveredPopover(null);
      hoverCloseTimerRef.current = null;
    }, 170);
  };

  const openPopoverAtRect = (issue: CheckIssue, rect: DOMRect) => {
    const surface = editorSurfaceRef.current;
    if (!surface) return;
    const surfaceRect = surface.getBoundingClientRect();
    const popoverWidth = 300;
    const rawLeft = rect.left - surfaceRect.left;
    const maxLeft = Math.max(12, surfaceRect.width - popoverWidth - 12);
    const left = Math.min(Math.max(12, rawLeft), maxLeft);
    const spaceBelow = surfaceRect.bottom - rect.bottom;
    const spaceAbove = rect.top - surfaceRect.top;
    const placement: 'below' | 'above' =
      spaceBelow < 170 && spaceAbove > 140 ? 'above' : 'below';
    const top =
      placement === 'below'
        ? rect.bottom - surfaceRect.top + 8
        : rect.top - surfaceRect.top - 8;

    setHoveredPopover({ issue, top, left, placement });
  };

  const syncScroll = () => {
    if (!textareaRef.current || !backdropRef.current) return;
    backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    backdropRef.current.scrollLeft = textareaRef.current.scrollLeft;
  };

  const handleEditorMouseMove = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    if (!backdropRef.current || openIssues.length === 0) {
      return;
    }
    const marks = backdropRef.current.querySelectorAll<HTMLElement>('mark[data-issue-id]');
    for (const mark of marks) {
      const rects = mark.getClientRects();
      for (const rect of rects) {
        if (
          e.clientX >= rect.left - 2 &&
          e.clientX <= rect.right + 2 &&
          e.clientY >= rect.top - 2 &&
          e.clientY <= rect.bottom + 4
        ) {
          const issueId = mark.dataset.issueId;
          const match = openIssues.find((item) => item.id === issueId);
          if (match) {
            cancelHoverClose();
            if (hoveredPopover?.issue.id !== match.id) {
              openPopoverAtRect(match, rect);
            }
            return;
          }
        }
      }
    }
    if (hoveredPopover) {
      scheduleHoverClose();
    }
  };

  const checkDesc = getCheckProvider(checkProviderId);
  const providerMeta = {
    label: checkDesc.shortLabel,
    external: !checkDesc.alwaysLocal && !checkDesc.requiresLocalOllama,
  };
  const willTransmitExternally = !offlineOnly && providerMeta.external;

  const handleCopy = async () => {
    if (!text) return;
    const ok = await copyToClipboard(text);
    setCopied(ok);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (ok) {
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
    }
  };

  const handleToggleDictate = async () => {
    if (!onTranscribeAudio) return;
    setSttError(null);

    if (isDictating && recordingRef.current) {
      setIsDictating(false);
      setIsTranscribing(true);
      try {
        const spoken = await recordingRef.current.stop();
        recordingRef.current = null;
        applyDictatedToEditor(spoken);
      } catch (err) {
        recordingRef.current = null;
        setSttError(err instanceof Error ? err.message : 'Failed to process microphone audio.');
      } finally {
        setIsTranscribing(false);
      }
      return;
    }

    captureTextareaSelection();
    try {
      const active = await startUnifiedDictation({
        language: checkLanguage,
        offlineOnly,
        requiredAudioFormat,
        onTranscribeAudio,
        onAutoResult: (spoken) => {
          recordingRef.current = null;
          setIsDictating(false);
          applyDictatedToEditor(spoken);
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

  const startSpeaking = async (rateToUse: number, startOffset = 0) => {
    if (!text.trim()) return;
    setIsSpeaking(true);
    await speakText({
      text,
      language: checkLanguage,
      rate: rateToUse,
      startOffset,
      synthesizeCloud: onSynthesizeSpeech,
      onWord: (range) => setSpokenRange(range),
      onEnd: () => {
        setIsSpeaking(false);
        setSpokenRange(null);
      },
      onError: (msg) => {
        setIsSpeaking(false);
        setSpokenRange(null);
        setSttError(msg);
      },
    });
  };

  const handleToggleSpeak = async () => {
    setSttError(null);
    if (isSpeaking) {
      setIsSpeaking(false);
      setSpokenRange(null);
      await stopSpeaking();
      return;
    }
    await startSpeaking(effectiveRate);
  };

  const handleChangeSpeed = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextRate = clampTtsRate(Number(e.target.value));
    onChangeTtsRate?.(nextRate);
    if (isSpeaking && !setActiveSpeechRate(nextRate)) {
      const resumeOffset = spokenRange?.start ?? 0;
      void startSpeaking(nextRate, resumeOffset);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (!isChecking) {
        onCheckText();
      }
      return;
    }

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
        selectionRef.current = {
          start: formatted.nextCursor,
          end: formatted.nextCursor,
          text: formatted.nextText,
        };
        onChangeText(formatted.nextText);
        if (typeof window !== 'undefined') {
          window.requestAnimationFrame(() => {
            if (textareaRef.current && typeof textareaRef.current.setSelectionRange === 'function') {
              textareaRef.current.setSelectionRange(formatted.nextCursor, formatted.nextCursor);
            }
          });
        }
      }
    }
  };

  return (
    <section className="editor-pane" aria-label="Writing workspace">
      <div className="pane-toolbar">
        <div className="toolbar-group">
          <label className="inline-field" htmlFor="check-language-select">
            <Languages size={15} aria-hidden="true" />
            <span className="sr-only">Checking language</span>
            <select
              id="check-language-select"
              aria-label="Checking language"
              value={checkLanguage}
              onChange={(e) => onChangeCheckLanguage(e.target.value)}
              className="select-control"
            >
              {languages.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="btn btn-primary"
            onClick={onCheckText}
            disabled={isChecking}
            title="Check spelling and grammar (Ctrl+Enter)"
          >
            {isChecking ? (
              <>
                <Loader2 size={16} className="spin" aria-hidden="true" />
                <span>{t.checking}</span>
              </>
            ) : (
              <>
                <Sparkles size={16} aria-hidden="true" />
                <span>{t.checkText}</span>
              </>
            )}
          </button>

          {onTranscribeAudio && (
            <button
              type="button"
              className={`btn btn-secondary btn-dictate ${isDictating ? 'recording' : ''}`}
              onClick={() => void handleToggleDictate()}
              disabled={isTranscribing}
              title={
                isDictating
                  ? 'Stop recording and transcribe speech'
                  : 'Dictate with microphone (uses Frontier AI when active, or Local Whisper)'
              }
              aria-label={isDictating ? 'Stop dictation' : 'Start voice dictation'}
            >
              {isTranscribing ? (
                <>
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                  <span>{t.transcribing}</span>
                </>
              ) : isDictating ? (
                <>
                  <Square size={14} aria-hidden="true" />
                  <span>{t.stop}</span>
                </>
              ) : (
                <>
                  <Mic size={15} aria-hidden="true" />
                  <span>{t.dictate}</span>
                </>
              )}
            </button>
          )}

          <div className="tts-control-group">
            <button
              type="button"
              className={`btn btn-secondary btn-tts ${isSpeaking ? 'speaking' : ''}`}
              onClick={() => void handleToggleSpeak()}
              disabled={!text.trim() && !isSpeaking}
              title={isSpeaking ? t.stop : t.readAloud}
              aria-label={isSpeaking ? t.stop : t.readAloud}
            >
              {isSpeaking ? (
                <>
                  <Square size={14} aria-hidden="true" />
                  <span>{t.stop}</span>
                </>
              ) : (
                <>
                  <Volume2 size={15} aria-hidden="true" />
                  <span>{t.readAloud}</span>
                </>
              )}
            </button>
            <select
              className="select-control tts-rate-select"
              value={effectiveRate}
              onChange={handleChangeSpeed}
              aria-label={t.speechSpeed}
              title={t.speechSpeed}
            >
              {TTS_SPEED_OPTIONS.map((rate) => (
                <option key={rate} value={rate}>
                  {rate}×
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="toolbar-group">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onUndo}
            disabled={!canUndo}
            title={canUndo ? `Undo (${undoCount} step${undoCount === 1 ? '' : 's'} available)` : 'Nothing to undo'}
            aria-label="Undo edit"
          >
            <Undo2 size={15} aria-hidden="true" />
            <span>{t.undo}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo edit"
            aria-label="Redo edit"
          >
            <Redo2 size={15} aria-hidden="true" />
            <span>{t.redo}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onLoadSample}
            title="Insert sample draft with spelling and grammar examples"
          >
            <FileText size={15} aria-hidden="true" />
            <span>{t.sample}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={handleCopy}
            disabled={!text}
            aria-label="Copy document text"
          >
            {copied ? <CheckCircle2 size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            <span>{copied ? t.copied : t.copy}</span>
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClearText}
            disabled={!text}
            aria-label="Clear document text"
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>{t.clear}</span>
          </button>
        </div>
      </div>

      <div className="privacy-strip" role="status">
        <ShieldCheck size={14} aria-hidden="true" />
        {sttError ? (
          <span className="stt-error-text">{sttError}</span>
        ) : offlineOnly || !willTransmitExternally ? (
          <span>
            <strong>{t.localOnlyLabel}</strong> ({offlineOnly ? t.offlineOnlyMode : providerMeta.label}).
          </span>
        ) : (
          <span>
            <strong>{providerMeta.label}</strong>
          </span>
        )}
      </div>

      <div className="editor-surface" ref={editorSurfaceRef}>
        <div
          ref={backdropRef}
          className={`editor-backdrop font-${fontSize}`}
          dir={isRtl ? 'rtl' : 'ltr'}
          lang={textPresentation.lang}
          aria-hidden="true"
        >
          {backdropSegments.map((seg, index) =>
            seg.kind === 'plain' ? (
              seg.isSpoken ? (
                <mark
                  key={`bg-spoken-${index}`}
                  data-spoken-word="true"
                  className="backdrop-mark spoken-word"
                >
                  {seg.text}
                </mark>
              ) : (
                <span key={`bg-plain-${index}`} className="backdrop-plain">
                  {seg.text}
                </span>
              )
            ) : (
              <mark
                key={`bg-${seg.issue!.id}-${seg.start}`}
                data-issue-id={seg.issue!.id}
                data-spoken-word={seg.isSpoken ? 'true' : undefined}
                className={`backdrop-mark category-${seg.issue!.category} ${
                  seg.isSelected || hoveredPopover?.issue.id === seg.issue!.id ? 'active' : ''
                } ${seg.isSpoken ? 'spoken-word' : ''}`}
              >
                {seg.text}
              </mark>
            ),
          )}
          {text.endsWith('\n') ? '\n' : ''}
        </div>

        <textarea
          ref={textareaRef}
          id="grammeron-editor"
          aria-label="Document editor"
          rows={2}
          className={`editor-textarea font-${fontSize} ${
            hoveredPopover ? 'has-hovered-issue' : ''
          }`}
          dir={isRtl ? 'rtl' : 'ltr'}
          lang={textPresentation.lang}
          placeholder={t.editorPlaceholder}
          value={text}
          onChange={(e) => {
            const nextVal = e.target.value;
            selectionRef.current = {
              start: e.target.selectionStart ?? nextVal.length,
              end: e.target.selectionEnd ?? nextVal.length,
              text: nextVal,
            };
            onChangeText(nextVal);
          }}
          onSelect={captureTextareaSelection}
          onClick={captureTextareaSelection}
          onKeyUp={captureTextareaSelection}
          onScroll={syncScroll}
          onMouseMove={handleEditorMouseMove}
          onMouseLeave={scheduleHoverClose}
          onKeyDown={handleKeyDown}
          spellCheck={false}
        />

        {hoveredPopover && (
          <div
            className={`hover-suggestion-popover placement-${hoveredPopover.placement}`}
            role="dialog"
            aria-label="Writing suggestion"
            style={{
              top: `${hoveredPopover.top}px`,
              left: `${hoveredPopover.left}px`,
            }}
            onMouseEnter={cancelHoverClose}
            onMouseLeave={scheduleHoverClose}
          >
            <div className="hover-popover-header">
              <span
                className={`hover-popover-badge category-${hoveredPopover.issue.category}`}
              >
                {hoveredPopover.issue.category === 'spelling'
                  ? 'Spelling'
                  : hoveredPopover.issue.category === 'synonym'
                    ? 'Synonyms'
                    : hoveredPopover.issue.category === 'style'
                      ? 'Wording'
                      : hoveredPopover.issue.category === 'punctuation'
                        ? 'Punctuation'
                        : 'Grammar'}
              </span>
              <button
                type="button"
                className="hover-popover-close"
                onClick={() => setHoveredPopover(null)}
                aria-label="Close suggestion"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <p className="hover-popover-message">{hoveredPopover.issue.message}</p>

            {hoveredPopover.issue.replacements.length > 0 ? (
              <div className="hover-popover-diff">
                <del className="hover-diff-old">
                  {hoveredPopover.issue.originalText.trim() || '(space)'}
                </del>
                <span className="hover-diff-arrow" aria-hidden="true">
                  →
                </span>
                <div className="hover-popover-replacements">
                  {hoveredPopover.issue.replacements.slice(0, 3).map((rep) => (
                    <button
                      key={rep}
                      type="button"
                      className={`hover-replacement-btn category-${hoveredPopover.issue.category}`}
                      onClick={() => {
                        onAcceptSuggestion?.(hoveredPopover.issue.id, rep);
                        setHoveredPopover(null);
                      }}
                    >
                      {rep === '' ? 'Remove' : rep}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="hover-popover-hint">
                Review and edit this phrase directly in the editor.
              </p>
            )}

            <div className="hover-popover-footer">
              <button
                type="button"
                className="hover-dismiss-btn"
                onClick={() => {
                  onDismissIssue?.(hoveredPopover.issue.id);
                  setHoveredPopover(null);
                }}
              >
                Dismiss
              </button>
              <button
                type="button"
                className="hover-select-btn"
                onClick={() => {
                  onSelectIssue(hoveredPopover.issue.id);
                  setHoveredPopover(null);
                }}
              >
                Inspect in sidebar
              </button>
            </div>
          </div>
        )}
      </div>

      {openIssues.length > 0 && (
        <div className="context-preview-card">
          <div className="context-preview-header">
            <span className="context-preview-title">
              {t.issuesInContext} ({openIssues.length})
            </span>
            <button
              type="button"
              className="btn-link"
              onClick={() => setShowContextPreview((v) => !v)}
            >
              {showContextPreview ? (
                <>
                  <EyeOff size={14} aria-hidden="true" />
                  <span>{t.hideHighlights}</span>
                </>
              ) : (
                <>
                  <Eye size={14} aria-hidden="true" />
                  <span>{t.showHighlights}</span>
                </>
              )}
            </button>
          </div>

          {showContextPreview && (
            <div
              className={`context-preview-body font-${fontSize}`}
              dir={isRtl ? 'rtl' : 'ltr'}
              lang={textPresentation.lang}
              aria-label="Annotated text preview"
            >
              {segments.map((seg, index) =>
                seg.kind === 'plain' ? (
                  <React.Fragment key={`plain-${index}`}>{seg.text}</React.Fragment>
                ) : (
                  <button
                    key={seg.issue!.id}
                    type="button"
                    onClick={() => onSelectIssue(seg.issue!.id)}
                    onMouseEnter={(e) => {
                      cancelHoverClose();
                      const mark = backdropRef.current?.querySelector<HTMLElement>(
                        `mark[data-issue-id="${seg.issue!.id}"]`,
                      );
                      openPopoverAtRect(
                        seg.issue!,
                        mark ? mark.getBoundingClientRect() : e.currentTarget.getBoundingClientRect(),
                      );
                    }}
                    onMouseLeave={scheduleHoverClose}
                    className={`issue-underline category-${seg.issue!.category} ${
                      seg.isSelected ? 'selected' : ''
                    }`}
                    title={`${seg.issue!.category}: ${seg.issue!.message}`}
                  >
                    {seg.text}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      )}

      <div className="editor-footer" aria-label="Document statistics">
        <span>{stats.words.toLocaleString()} {t.wordsLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{stats.characters.toLocaleString()} {t.charactersLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{stats.sentences.toLocaleString()} {t.sentencesLabel}</span>
        <span aria-hidden="true">·</span>
        <span>
          {stats.readingTimeMinutes === 0
            ? `0 ${t.minReadLabel}`
            : `~${stats.readingTimeMinutes} ${t.minReadLabel}`}
        </span>
      </div>
    </section>
  );
};
