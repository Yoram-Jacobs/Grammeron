import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Globe, Globe2, PenLine, Settings } from 'lucide-react';
import { BrandLogo } from './components/BrandLogo';
import { EditorPane } from './components/EditorPane';
import { IssueSidebar } from './components/IssueSidebar';
import { SettingsModal } from './components/SettingsModal';
import { TranslatePane } from './components/TranslatePane';
import { createGrammeronBridge, type GrammeronBridge } from './services/bridge';
import {
  getUiStrings,
  isRtlUiLanguage,
  UI_LANGUAGE_OPTIONS,
  type UiLanguageCode,
} from './shared/i18n';
import { DEFAULT_CHECK_LANGUAGES, supportsAutoDetectTranslation } from './shared/languages';
import {
  applyLiveCheckResult,
  planLiveCheckStep,
  primeLiveCheckCache,
  type LiveCheckCache,
  type LiveCheckPlan,
} from './shared/liveCheck';
import {
  applyLiveTranslationResult,
  planLiveTranslationStep,
  primeLiveTranslationCache,
  type LiveTranslationCache,
  type LiveTranslationPlan,
} from './shared/liveTranslation';
import { isProviderSelectionExternal, resolveSttCapability } from './shared/providerRegistry';
import {
  applyAllOpenReplacements,
  applyIssueReplacement,
  dismissIssue,
  markIssuesStaleOnManualEdit,
  SAMPLE_DRAFT_TEXT,
  type TextSnapshot,
} from './shared/textEngine';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type CheckIssue,
  type CheckMode,
  type LanguageOption,
  type ProviderError,
} from './shared/types';

export type WorkspaceTab = 'write' | 'translate';

export interface AppProps {
  bridge?: GrammeronBridge;
  initialText?: string;
}

const MAX_HISTORY = 80;

export const App: React.FC<AppProps> = ({ bridge: injectedBridge, initialText = '' }) => {
  const bridge = useMemo(() => injectedBridge ?? createGrammeronBridge(), [injectedBridge]);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('write');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const [checkLanguages, setCheckLanguages] = useState<LanguageOption[]>(DEFAULT_CHECK_LANGUAGES);

  // Main Editor + Undo/Redo History
  const [text, setText] = useState<string>(initialText);
  const [issues, setIssues] = useState<CheckIssue[]>([]);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<TextSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<TextSnapshot[]>([]);
  const lastManualSnapshotAt = useRef<number>(0);

  // Check State
  const [isChecking, setIsChecking] = useState(false);
  const [hasCheckedOnce, setHasCheckedOnce] = useState(false);
  const [lastProviderLabel, setLastProviderLabel] = useState<string | null>(null);
  const [detectedLanguageLabel, setDetectedLanguageLabel] = useState<string | null>(null);
  const [checkWarnings, setCheckWarnings] = useState<string[]>([]);
  const [checkError, setCheckError] = useState<ProviderError | null>(null);
  const checkRequestIdRef = useRef(0);
  const liveCheckCacheRef = useRef<LiveCheckCache | null>(null);

  // Translation State (kept strictly separate from main editor text)
  const [translateSourceText, setTranslateSourceText] = useState<string>('');
  const [translatedText, setTranslatedText] = useState<string>('');
  const [translateAlternatives, setTranslateAlternatives] = useState<string[]>([]);
  const [detectedTranslateSourceLang, setDetectedTranslateSourceLang] = useState<string | null>(null);
  const [translateAttribution, setTranslateAttribution] = useState<string | null>(null);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translateError, setTranslateError] = useState<ProviderError | null>(null);
  const translateRequestIdRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const lastTranslatedSignatureRef = useRef<string>('');
  const liveTranslationCacheRef = useRef<LiveTranslationCache | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const loaded = await bridge.getSettings();
        if (!active) return;
        setSettings(loaded);
        const langs = await bridge.listCheckLanguages(loaded);
        if (active && langs.length > 0) {
          setCheckLanguages(langs);
        }
      } catch {
        // Keep defaults if settings fail to load
      }
    })();
    return () => {
      active = false;
    };
  }, [bridge]);

  const pushSnapshot = useCallback((snapshot: TextSnapshot) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snapshot]);
    setRedoStack([]);
  }, []);

  const handleManualTextChange = useCallback(
    (nextText: string) => {
      const now = Date.now();
      if (now - lastManualSnapshotAt.current > 600) {
        pushSnapshot({ text, issues, label: 'Edit text' });
        lastManualSnapshotAt.current = now;
      }
      setIssues((prev) => markIssuesStaleOnManualEdit(text, nextText, prev));
      setText(nextText);
      if (checkError?.code === 'empty_text' && nextText.trim()) {
        setCheckError(null);
      }
    },
    [text, issues, pushSnapshot, checkError],
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, { text, issues, label: 'Undoable state' }]);
    skipNextAutoCheckRef.current = true;
    const sig = `${settingsRef.current.checkProvider}::${settingsRef.current.checkLanguage}`;
    liveCheckCacheRef.current = primeLiveCheckCache(previous.text, previous.issues, sig);
    setText(previous.text);
    setIssues(previous.issues);
    setSelectedIssueId(null);
  }, [undoStack, text, issues]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), { text, issues, label: 'Redoable state' }]);
    skipNextAutoCheckRef.current = true;
    const sig = `${settingsRef.current.checkProvider}::${settingsRef.current.checkLanguage}`;
    liveCheckCacheRef.current = primeLiveCheckCache(next.text, next.issues, sig);
    setText(next.text);
    setIssues(next.issues);
    setSelectedIssueId(null);
  }, [redoStack, text, issues]);

  const runCheckWithSettings = useCallback(
    async (effectiveSettings: AppSettings, targetText: string, mode: CheckMode = 'standard') => {
      const requestId = ++checkRequestIdRef.current;
      const signatureKey = `${effectiveSettings.checkProvider}::${effectiveSettings.checkLanguage}`;
      setIsChecking(true);
      setCheckError(null);
      setCheckWarnings([]);

      try {
        const res = await bridge.checkText({
          text: targetText,
          language: effectiveSettings.checkLanguage,
          ...(mode === 'improve-phrasing' ? { mode } : {}),
          settings: effectiveSettings,
        });
        if (requestId !== checkRequestIdRef.current) return;

        setHasCheckedOnce(true);
        setLastProviderLabel(res.providerLabel);

        if (!res.ok) {
          setCheckError(
            res.error ?? {
              code: 'provider_error',
              message: 'The checking service could not process your text.',
            },
          );
          setIssues([]);
          setSelectedIssueId(null);
          setDetectedLanguageLabel(null);
          return;
        }

        liveCheckCacheRef.current = primeLiveCheckCache(targetText, res.issues, signatureKey);
        setIssues(res.issues);
        setSelectedIssueId(res.issues[0]?.id ?? null);
        setCheckWarnings(res.warnings ?? []);
        setDetectedLanguageLabel(
          res.detectedLanguage ? res.detectedLanguage.name : null,
        );
      } catch (err) {
        if (requestId !== checkRequestIdRef.current) return;
        setHasCheckedOnce(true);
        setCheckError({
          code: 'provider_error',
          message: err instanceof Error ? err.message : 'Unexpected checking failure.',
        });
      } finally {
        if (requestId === checkRequestIdRef.current) {
          setIsChecking(false);
        }
      }
    },
    [bridge],
  );

  const runIncrementalCheckStep = useCallback(
    async (
      plan: Extract<LiveCheckPlan, { action: 'check' }>,
      effectiveSettings: AppSettings,
    ) => {
      const requestId = ++checkRequestIdRef.current;
      setIsChecking(true);
      setCheckError(null);
      setCheckWarnings([]);

      try {
        const res = await bridge.checkText({
          text: plan.textToSend,
          language: effectiveSettings.checkLanguage,
          settings: effectiveSettings,
        });
        if (requestId !== checkRequestIdRef.current) return;

        setHasCheckedOnce(true);
        setLastProviderLabel(res.providerLabel);

        if (!res.ok) {
          setCheckError(
            res.error ?? {
              code: 'provider_error',
              message: 'The checking service could not process your text.',
            },
          );
          return;
        }

        const applied = applyLiveCheckResult(plan, res.issues);
        liveCheckCacheRef.current = applied.nextCache;
        setIssues(applied.issues);
        setSelectedIssueId((prev) => {
          const keepExisting = applied.issues.find(
            (item) => item.status === 'open' && item.id === prev,
          );
          return keepExisting?.id ?? applied.issues.find((item) => item.status === 'open')?.id ?? null;
        });
        setCheckWarnings(res.warnings ?? []);
        setDetectedLanguageLabel(
          res.detectedLanguage ? res.detectedLanguage.name : null,
        );
      } catch (err) {
        if (requestId !== checkRequestIdRef.current) return;
        setHasCheckedOnce(true);
        setCheckError({
          code: 'provider_error',
          message: err instanceof Error ? err.message : 'Unexpected checking failure.',
        });
      } finally {
        if (requestId === checkRequestIdRef.current) {
          setIsChecking(false);
        }
      }
    },
    [bridge],
  );

  const handleCheckText = useCallback(() => {
    const signatureKey = `${settings.checkProvider}::${settings.checkLanguage}`;
    const openCount = issues.filter((item) => item.status === 'open').length;
    const plan = planLiveCheckStep(liveCheckCacheRef.current, text, signatureKey);
    const textAlreadyCheckedClean = plan.action === 'noop' || plan.action === 'restore';
    const mode: CheckMode =
      hasCheckedOnce && !checkError && openCount === 0 && textAlreadyCheckedClean
        ? 'improve-phrasing'
        : 'standard';
    void runCheckWithSettings(settings, text, mode);
  }, [runCheckWithSettings, settings, text, issues, hasCheckedOnce, checkError]);

  // Auto-check as the user types incrementally by sentence without re-sending untouched text.
  const skipNextAutoCheckRef = useRef(false);
  useEffect(() => {
    if (skipNextAutoCheckRef.current) {
      skipNextAutoCheckRef.current = false;
      return;
    }
    if (activeTab !== 'write') return;

    if (!text.trim()) {
      checkRequestIdRef.current += 1;
      liveCheckCacheRef.current = null;
      setIsChecking(false);
      return;
    }

    const signatureKey = `${settings.checkProvider}::${settings.checkLanguage}`;
    const plan = planLiveCheckStep(
      liveCheckCacheRef.current,
      text,
      signatureKey,
      settings.checkProvider === 'local-ollama',
    );

    if (plan.action === 'noop') {
      return;
    }

    if (plan.action === 'restore') {
      checkRequestIdRef.current += 1;
      liveCheckCacheRef.current = plan.nextCache;
      setIsChecking(false);
      setIssues(plan.issues);
      setSelectedIssueId(plan.issues.find((item) => item.status === 'open')?.id ?? null);
      return;
    }

    if (plan.action !== 'check') {
      return;
    }

    const timer = window.setTimeout(() => {
      void runIncrementalCheckStep(plan, settings);
    }, plan.debounceMs);
    return () => window.clearTimeout(timer);
  }, [activeTab, text, settings, runIncrementalCheckStep]);

  const handleAcceptSuggestion = useCallback(
    (issueId: string, replacement: string) => {
      const outcome = applyIssueReplacement(text, issues, issueId, replacement);
      if (!outcome.applied) {
        setIssues(outcome.nextIssues);
        return;
      }
      pushSnapshot({ text, issues, label: 'Apply suggestion' });
      lastManualSnapshotAt.current = 0;
      skipNextAutoCheckRef.current = true;
      const sig = `${settingsRef.current.checkProvider}::${settingsRef.current.checkLanguage}`;
      liveCheckCacheRef.current = primeLiveCheckCache(outcome.nextText, outcome.nextIssues, sig);
      setText(outcome.nextText);
      setIssues(outcome.nextIssues);
      const nextOpen = outcome.nextIssues.find((item) => item.status === 'open');
      setSelectedIssueId(nextOpen?.id ?? null);
    },
    [text, issues, pushSnapshot],
  );

  const handleApplyAll = useCallback(() => {
    const outcome = applyAllOpenReplacements(text, issues);
    if (outcome.appliedCount === 0) {
      return;
    }
    pushSnapshot({ text, issues, label: 'Apply all suggestions' });
    lastManualSnapshotAt.current = 0;
    skipNextAutoCheckRef.current = true;
    const sig = `${settingsRef.current.checkProvider}::${settingsRef.current.checkLanguage}`;
    liveCheckCacheRef.current = primeLiveCheckCache(outcome.nextText, outcome.nextIssues, sig);
    setText(outcome.nextText);
    setIssues(outcome.nextIssues);
    const nextOpen = outcome.nextIssues.find((item) => item.status === 'open');
    setSelectedIssueId(nextOpen?.id ?? null);
  }, [text, issues, pushSnapshot]);

  const handleDismissIssue = useCallback(
    (issueId: string) => {
      pushSnapshot({ text, issues, label: 'Dismiss suggestion' });
      const nextIssues = dismissIssue(issues, issueId);
      const sig = `${settingsRef.current.checkProvider}::${settingsRef.current.checkLanguage}`;
      liveCheckCacheRef.current = primeLiveCheckCache(text, nextIssues, sig);
      setIssues(nextIssues);
      if (selectedIssueId === issueId) {
        const nextOpen = nextIssues.find((item) => item.status === 'open');
        setSelectedIssueId(nextOpen?.id ?? null);
      }
    },
    [text, issues, selectedIssueId, pushSnapshot],
  );

  const handleLoadSample = useCallback(() => {
    if (text !== SAMPLE_DRAFT_TEXT) {
      pushSnapshot({ text, issues, label: 'Load sample draft' });
      lastManualSnapshotAt.current = 0;
    }
    liveCheckCacheRef.current = null;
    setText(SAMPLE_DRAFT_TEXT);
    setIssues([]);
    setCheckError(null);
    setHasCheckedOnce(false);
    setSelectedIssueId(null);
  }, [text, issues, pushSnapshot]);

  const handleClearText = useCallback(() => {
    if (!text) return;
    pushSnapshot({ text, issues, label: 'Clear draft' });
    lastManualSnapshotAt.current = 0;
    liveCheckCacheRef.current = null;
    setText('');
    setIssues([]);
    setCheckError(null);
    setHasCheckedOnce(false);
    setSelectedIssueId(null);
  }, [text, issues, pushSnapshot]);

  const handleSaveSettings = useCallback(
    async (next: AppSettings) => {
      let adjusted = { ...next };
      if (
        !supportsAutoDetectTranslation(adjusted.translateProvider) &&
        adjusted.translateSourceLang === 'auto'
      ) {
        adjusted = { ...adjusted, translateSourceLang: 'en' };
      }

      const saved = await bridge.saveSettings(adjusted);
      setSettings(saved);
      const langs = await bridge.listCheckLanguages(saved);
      if (langs.length > 0) {
        setCheckLanguages(langs);
      }
      setCheckError(null);
      setTranslateError(null);
    },
    [bridge],
  );

  const handleSwitchToLocalOffline = useCallback(async () => {
    const nextSettings: AppSettings = {
      ...settings,
      checkProvider: 'local-basic',
      checkLanguage:
        settings.checkLanguage === 'auto' || settings.checkLanguage.startsWith('en')
          ? settings.checkLanguage
          : 'en-US',
    };
    const saved = await bridge.saveSettings(nextSettings);
    setSettings(saved);
    const langs = await bridge.listCheckLanguages(saved);
    if (langs.length > 0) {
      setCheckLanguages(langs);
    }
    if (text.trim()) {
      await runCheckWithSettings(saved, text);
    } else {
      setCheckError(null);
    }
  }, [settings, bridge, text, runCheckWithSettings]);

  const handleChangeCheckLanguage = useCallback(
    async (code: string) => {
      const next = { ...settings, checkLanguage: code };
      const saved = await bridge.saveSettings(next);
      setSettings(saved);
    },
    [settings, bridge],
  );

  const handleChangeTtsRate = useCallback(
    async (rate: number) => {
      const next = { ...settings, ttsRate: rate };
      const saved = await bridge.saveSettings(next);
      setSettings(saved);
    },
    [settings, bridge],
  );

  const handleSwitchTab = useCallback(
    (tab: WorkspaceTab) => {
      setActiveTab(tab);
      if (tab === 'translate' && !translateSourceText.trim() && text.trim()) {
        setTranslateSourceText(text);
      }
    },
    [translateSourceText, text],
  );

  const handleChangeTranslateSourceLang = useCallback(
    (code: string) => {
      setSettings((prev) => {
        const updated = { ...prev, translateSourceLang: code };
        void bridge.saveSettings(updated);
        return updated;
      });
      setTranslateError(null);
    },
    [bridge],
  );

  const handleChangeTranslateTargetLang = useCallback(
    (code: string) => {
      setSettings((prev) => {
        const updated = { ...prev, translateTargetLang: code };
        void bridge.saveSettings(updated);
        return updated;
      });
      setTranslateError(null);
    },
    [bridge],
  );

  const handleChangeTranslateLanguagePair = useCallback(
    (sourceLang: string, targetLang: string) => {
      setSettings((prev) => {
        if (prev.translateSourceLang === sourceLang && prev.translateTargetLang === targetLang) {
          return prev;
        }
        const updated = {
          ...prev,
          translateSourceLang: sourceLang,
          translateTargetLang: targetLang,
        };
        settingsRef.current = updated;
        void bridge.saveSettings(updated);
        return updated;
      });
      setTranslateError(null);
    },
    [bridge],
  );

  const handleSwapLanguages = useCallback(() => {
    if (settings.translateSourceLang === 'auto') return;
    const nextSource = settings.translateTargetLang;
    const nextTarget = settings.translateSourceLang;
    setSettings((prev) => {
      const updated = {
        ...prev,
        translateSourceLang: nextSource,
        translateTargetLang: nextTarget,
      };
      void bridge.saveSettings(updated);
      return updated;
    });
    if (translatedText) {
      setTranslateSourceText(translatedText);
      setTranslatedText('');
      setTranslateAlternatives([]);
      setTranslateAttribution(null);
    }
    setTranslateError(null);
  }, [settings.translateSourceLang, settings.translateTargetLang, translatedText, bridge]);

  const handleTranslate = useCallback(
    async (
      overrideText?: string,
      overrideLangs?: { sourceLang?: string; targetLang?: string },
    ): Promise<string | null> => {
      const effectiveSettings = settingsRef.current;
      const sourceLang = overrideLangs?.sourceLang ?? effectiveSettings.translateSourceLang;
      const targetLang = overrideLangs?.targetLang ?? effectiveSettings.translateTargetLang;
      const sourceToTranslate = typeof overrideText === 'string' ? overrideText : translateSourceText;
      const signatureKey = `${sourceLang}::${targetLang}::${effectiveSettings.translateProvider}`;
      const signature = `${sourceToTranslate}::${signatureKey}`;
      lastTranslatedSignatureRef.current = signature;

      const requestId = ++translateRequestIdRef.current;
      setIsTranslating(true);
      setTranslateError(null);

      try {
        const res = await bridge.translateText({
          text: sourceToTranslate,
          sourceLang,
          targetLang,
          settings: effectiveSettings,
        });
        if (requestId !== translateRequestIdRef.current) return null;

        if (!res.ok) {
          setTranslateError(
            res.error ?? {
              code: 'provider_error',
              message: 'Translation failed.',
            },
          );
          return null;
        }

        const outText = res.translatedText ?? '';
        liveTranslationCacheRef.current = primeLiveTranslationCache(
          sourceToTranslate,
          outText,
          signatureKey,
        );
        setTranslatedText(outText);
        setTranslateAlternatives(res.alternatives ?? []);
        setDetectedTranslateSourceLang(res.detectedSourceLang ?? null);
        setTranslateAttribution(res.attribution ?? null);
        return outText;
      } catch (err) {
        if (requestId !== translateRequestIdRef.current) return null;
        setTranslateError({
          code: 'provider_error',
          message: err instanceof Error ? err.message : 'Unexpected translation error.',
        });
        return null;
      } finally {
        if (requestId === translateRequestIdRef.current) {
          setIsTranslating(false);
        }
      }
    },
    [bridge, translateSourceText],
  );

  const handleIncrementalLiveTranslate = useCallback(
    async (
      plan: Extract<LiveTranslationPlan, { action: 'translate' }>,
      fullSourceText: string,
      effectiveSettings: AppSettings,
    ) => {
      const sourceLang = effectiveSettings.translateSourceLang;
      const targetLang = effectiveSettings.translateTargetLang;
      const signatureKey = `${sourceLang}::${targetLang}::${effectiveSettings.translateProvider}`;
      lastTranslatedSignatureRef.current = `${fullSourceText}::${signatureKey}`;

      const requestId = ++translateRequestIdRef.current;
      setIsTranslating(true);
      setTranslateError(null);

      try {
        const res = await bridge.translateText({
          text: plan.textToSend,
          sourceLang,
          targetLang,
          settings: effectiveSettings,
        });
        if (requestId !== translateRequestIdRef.current) return;

        if (!res.ok) {
          setTranslateError(
            res.error ?? {
              code: 'provider_error',
              message: 'Translation failed.',
            },
          );
          return;
        }

        const applied = applyLiveTranslationResult(plan, res.translatedText ?? '');
        liveTranslationCacheRef.current = applied.nextCache;
        setTranslatedText(applied.fullTranslatedText);
        if (plan.mode !== 'append-words') {
          setTranslateAlternatives(res.alternatives ?? []);
          setDetectedTranslateSourceLang(res.detectedSourceLang ?? null);
          setTranslateAttribution(res.attribution ?? null);
        }
      } catch (err) {
        if (requestId !== translateRequestIdRef.current) return;
        setTranslateError({
          code: 'provider_error',
          message: err instanceof Error ? err.message : 'Unexpected translation error.',
        });
      } finally {
        if (requestId === translateRequestIdRef.current) {
          setIsTranslating(false);
        }
      }
    },
    [bridge],
  );

  // Live translation while typing: keeps approved translations as-is, restores checkpoints
  // on backspace, sends only newly added words, and re-checks sentence context at punctuation.
  useEffect(() => {
    if (activeTab !== 'translate') return;

    if (!translateSourceText.trim()) {
      translateRequestIdRef.current += 1;
      lastTranslatedSignatureRef.current = '';
      liveTranslationCacheRef.current = null;
      setIsTranslating(false);
      setTranslatedText('');
      setTranslateAlternatives([]);
      setDetectedTranslateSourceLang(null);
      setTranslateAttribution(null);
      setTranslateError(null);
      return;
    }

    if (
      settings.translateProvider === 'disabled' ||
      (settings.offlineOnly && isProviderSelectionExternal('translate', settings)) ||
      settings.translateSourceLang.toLowerCase() === settings.translateTargetLang.toLowerCase()
    ) {
      return;
    }

    const signatureKey = `${settings.translateSourceLang}::${settings.translateTargetLang}::${settings.translateProvider}`;
    const signature = `${translateSourceText}::${signatureKey}`;
    if (signature === lastTranslatedSignatureRef.current) {
      return;
    }

    const plan = planLiveTranslationStep(
      liveTranslationCacheRef.current,
      translateSourceText,
      signatureKey,
    );

    if (plan.action === 'noop') {
      lastTranslatedSignatureRef.current = signature;
      return;
    }

    if (plan.action === 'restore') {
      translateRequestIdRef.current += 1;
      liveTranslationCacheRef.current = plan.nextCache;
      lastTranslatedSignatureRef.current = signature;
      setIsTranslating(false);
      setTranslateError(null);
      setTranslatedText(plan.translatedText);
      return;
    }

    if (plan.action !== 'translate') {
      return;
    }

    const timer = window.setTimeout(() => {
      void handleIncrementalLiveTranslate(plan, translateSourceText, settings);
    }, plan.debounceMs);

    return () => window.clearTimeout(timer);
  }, [activeTab, translateSourceText, settings, handleIncrementalLiveTranslate]);

  const handleReplaceEditorFromTranslation = useCallback(
    (newText: string) => {
      pushSnapshot({ text, issues, label: 'Replace editor with translation' });
      lastManualSnapshotAt.current = 0;
      setText(newText);
      setIssues([]);
      setSelectedIssueId(null);
      setHasCheckedOnce(false);
    },
    [text, issues, pushSnapshot],
  );

  const handleClearTranslation = useCallback(() => {
    translateRequestIdRef.current += 1;
    lastTranslatedSignatureRef.current = '';
    liveTranslationCacheRef.current = null;
    setIsTranslating(false);
    setTranslateSourceText('');
    setTranslatedText('');
    setTranslateAlternatives([]);
    setDetectedTranslateSourceLang(null);
    setTranslateAttribution(null);
    setTranslateError(null);
  }, []);

  const t = useMemo(() => getUiStrings(settings.uiLanguage), [settings.uiLanguage]);

  useEffect(() => {
    if (!langMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(event.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [langMenuOpen]);

  useEffect(() => {
    document.title = `Grammeron — ${t.subtitle}`;
  }, [t.subtitle]);

  const handleChangeUiLanguage = useCallback(
    async (code: UiLanguageCode) => {
      setLangMenuOpen(false);
      const next = { ...settings, uiLanguage: code };
      setSettings(next);
      try {
        const saved = await bridge.saveSettings(next);
        setSettings(saved);
      } catch {
        // Keep optimistic UI language if storage fails.
      }
    },
    [settings, bridge],
  );

  return (
    <div className="app-shell" dir={isRtlUiLanguage(settings.uiLanguage) ? 'rtl' : 'ltr'}>
      <header className="app-header">
        <div className="brand-block">
          <BrandLogo size={32} />
          <div>
            <h1 className="brand-title">Grammeron</h1>
            <p className="brand-subtitle">{t.subtitle}</p>
          </div>
        </div>

        <nav className="mode-tabs" role="tablist" aria-label="Workspace modes">
          <button
            type="button"
            role="tab"
            className={`mode-tab ${activeTab === 'write' ? 'active' : ''}`}
            onClick={() => handleSwitchTab('write')}
            aria-selected={activeTab === 'write'}
          >
            <PenLine size={16} aria-hidden="true" />
            <span>{t.writeAndCheck}</span>
          </button>
          <button
            type="button"
            role="tab"
            className={`mode-tab ${activeTab === 'translate' ? 'active' : ''}`}
            onClick={() => handleSwitchTab('translate')}
            aria-selected={activeTab === 'translate'}
          >
            <Globe2 size={16} aria-hidden="true" />
            <span>{t.translateTab}</span>
          </button>
        </nav>

        <div className="header-actions">
          <div className="ui-lang-wrapper" ref={langMenuRef}>
            <button
              type="button"
              className="btn btn-secondary btn-globe"
              onClick={() => setLangMenuOpen((open) => !open)}
              aria-label={t.uiLanguageAria}
              aria-haspopup="menu"
              aria-expanded={langMenuOpen}
              title={t.uiLanguageAria}
            >
              <Globe size={16} aria-hidden="true" />
            </button>

            {langMenuOpen && (
              <div className="ui-lang-menu" role="menu" aria-label={t.uiLanguageAria}>
                {UI_LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={settings.uiLanguage === opt.code}
                    className={`ui-lang-option ${
                      settings.uiLanguage === opt.code ? 'active' : ''
                    }`}
                    onClick={() => void handleChangeUiLanguage(opt.code)}
                  >
                    <span>{opt.nativeLabel}</span>
                    {settings.uiLanguage === opt.code && (
                      <Check size={14} aria-hidden="true" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open settings"
          >
            <Settings size={16} aria-hidden="true" />
            <span>{t.settings}</span>
          </button>
        </div>
      </header>

      <main className="app-main">
        {activeTab === 'write' ? (
          <div className="write-layout">
            <EditorPane
              text={text}
              onChangeText={handleManualTextChange}
              checkLanguage={settings.checkLanguage}
              onChangeCheckLanguage={handleChangeCheckLanguage}
              languages={checkLanguages}
              issues={issues}
              selectedIssueId={selectedIssueId}
              onSelectIssue={setSelectedIssueId}
              onAcceptSuggestion={handleAcceptSuggestion}
              onDismissIssue={handleDismissIssue}
              onCheckText={handleCheckText}
              isChecking={isChecking}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              undoCount={undoStack.length}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onLoadSample={handleLoadSample}
              onClearText={handleClearText}
              fontSize={settings.editorFontSize}
              checkProviderId={settings.checkProvider}
              offlineOnly={settings.offlineOnly}
              uiStrings={t}
              requiredAudioFormat={resolveSttCapability(settings).audioFormat}
              onTranscribeAudio={async (audio) => {
                const res = await bridge.transcribeAudio({
                  ...audio,
                  language: settings.checkLanguage,
                  settings,
                });
                return {
                  ok: res.ok,
                  text: res.text,
                  errorMessage: res.error?.message,
                };
              }}
              onSynthesizeSpeech={
                bridge.synthesizeSpeech
                  ? (req) => bridge.synthesizeSpeech!({ ...req, settings })
                  : undefined
              }
              ttsRate={settings.ttsRate}
              onChangeTtsRate={handleChangeTtsRate}
            />

            <IssueSidebar
              text={text}
              issues={issues}
              selectedIssueId={selectedIssueId}
              onSelectIssue={setSelectedIssueId}
              onAcceptSuggestion={handleAcceptSuggestion}
              onDismissIssue={handleDismissIssue}
              onApplyAll={handleApplyAll}
              isChecking={isChecking}
              hasCheckedOnce={hasCheckedOnce}
              lastProviderLabel={lastProviderLabel}
              detectedLanguageLabel={detectedLanguageLabel}
              warnings={checkWarnings}
              checkError={checkError}
              onRetryCheck={handleCheckText}
              onSwitchToLocalOffline={handleSwitchToLocalOffline}
              onOpenSettings={() => setSettingsOpen(true)}
              uiStrings={t}
            />
          </div>
        ) : (
          <TranslatePane
            editorText={text}
            sourceText={translateSourceText}
            onChangeSourceText={setTranslateSourceText}
            sourceLang={settings.translateSourceLang}
            targetLang={settings.translateTargetLang}
            onChangeSourceLang={handleChangeTranslateSourceLang}
            onChangeTargetLang={handleChangeTranslateTargetLang}
            onChangeLanguagePair={handleChangeTranslateLanguagePair}
            onSwapLanguages={handleSwapLanguages}
            onTranslate={handleTranslate}
            isTranslating={isTranslating}
            translatedText={translatedText}
            alternatives={translateAlternatives}
            detectedSourceLang={detectedTranslateSourceLang}
            attribution={translateAttribution}
            translateError={translateError}
            translateProviderId={settings.translateProvider}
            offlineOnly={settings.offlineOnly}
            requiredAudioFormat={resolveSttCapability(settings).audioFormat}
            onReplaceEditorText={handleReplaceEditorFromTranslation}
            onClear={handleClearTranslation}
            onOpenSettings={() => setSettingsOpen(true)}
            uiStrings={t}
            onTranscribeAudio={async (audio, options) => {
              const effectiveSettings = settingsRef.current;
              const res = await bridge.transcribeAudio({
                ...audio,
                language: options?.language ?? effectiveSettings.translateSourceLang,
                settings: effectiveSettings,
              });
              return {
                ok: res.ok,
                text: res.text,
                errorMessage: res.error?.message,
              };
            }}
            onSynthesizeSpeech={
              bridge.synthesizeSpeech
                ? (req) => bridge.synthesizeSpeech!({ ...req, settings })
                : undefined
            }
            ttsRate={settings.ttsRate}
            onChangeTtsRate={handleChangeTtsRate}
          />
        )}
      </main>

      <SettingsModal
        isOpen={settingsOpen}
        settings={settings}
        uiStrings={t}
        onSave={handleSaveSettings}
        onClose={() => setSettingsOpen(false)}
        onTestConnection={(target, draftSettings) =>
          bridge.testConnection(target, draftSettings)
        }
        onOpenExternal={(url) => bridge.openExternal(url)}
        onGetOllamaStatus={(baseUrl) => bridge.getOllamaStatus(baseUrl)}
        onEnsureOllamaRunning={(baseUrl) => bridge.ensureOllamaRunning(baseUrl)}
        onInstallOllama={() => bridge.installOllama()}
        onPullOllamaModel={(model, baseUrl) => bridge.pullOllamaModel(model, baseUrl)}
        onOllamaPullProgress={(listener) => bridge.onOllamaPullProgress(listener)}
      />
    </div>
  );
};

export default App;
