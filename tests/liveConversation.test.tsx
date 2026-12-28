// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  startUnifiedDictation: vi.fn(),
  waitForSpeechActivity: vi.fn(),
  speakText: vi.fn(),
  stopSpeaking: vi.fn(async () => undefined),
}));

vi.mock('../src/utils/nativeDictation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/nativeDictation')>();
  return {
    ...actual,
    startUnifiedDictation: mocks.startUnifiedDictation,
    waitForSpeechActivity: mocks.waitForSpeechActivity,
  };
});

vi.mock('../src/utils/textToSpeech', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/utils/textToSpeech')>();
  return {
    ...actual,
    speakText: mocks.speakText,
    stopSpeaking: mocks.stopSpeaking,
  };
});

import { EditorPane } from '../src/components/EditorPane';
import { TranslatePane } from '../src/components/TranslatePane';
import { getUiStrings } from '../src/shared/i18n';

describe('TranslatePane Live Conversation loop', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('stops dictation after >3s pause, translates, reads aloud, and auto-resumes dictation on speech', async () => {
    let dictationTurn = 0;
    let secondTurnStarted = false;

    mocks.startUnifiedDictation.mockImplementation(async (opts) => {
      dictationTurn += 1;
      const currentTurn = dictationTurn;
      if (currentTurn === 1) {
        queueMicrotask(() => opts.onSpeechPause?.());
      } else {
        secondTurnStarted = true;
      }
      return {
        stop: async () => (currentTurn === 1 ? 'Hello friend' : ''),
        cancel: () => undefined,
      };
    });

    mocks.speakText.mockImplementation(async (opts) => {
      queueMicrotask(() => opts.onEnd?.());
    });

    let waitCalls = 0;
    mocks.waitForSpeechActivity.mockImplementation(async ({ signal }: { signal?: AbortSignal }) => {
      waitCalls += 1;
      if (waitCalls === 1) {
        return true;
      }
      return new Promise<boolean>((resolve) => {
        signal?.addEventListener('abort', () => resolve(false), { once: true });
      });
    });

    const onChangeSourceText = vi.fn();
    const onTranslate = vi.fn(async () => 'Hola amigo');

    render(
      <TranslatePane
        editorText=""
        sourceText=""
        onChangeSourceText={onChangeSourceText}
        sourceLang="en"
        targetLang="es"
        onChangeSourceLang={() => undefined}
        onChangeTargetLang={() => undefined}
        onSwapLanguages={() => undefined}
        onTranslate={onTranslate}
        isTranslating={false}
        translatedText=""
        alternatives={[]}
        detectedSourceLang={null}
        attribution={null}
        translateError={null}
        translateProviderId="mymemory-public"
        offlineOnly={false}
        onReplaceEditorText={() => undefined}
        onOpenSettings={() => undefined}
        uiStrings={getUiStrings('en')}
        onTranscribeAudio={async () => ({ ok: true, text: 'Hello friend' })}
      />,
    );

    const liveBtn = screen.getByRole('button', { name: /^live$/i });
    await act(async () => {
      fireEvent.click(liveBtn);
    });

    await waitFor(
      () => {
        expect(onChangeSourceText).toHaveBeenCalledWith('Hello friend');
        expect(onTranslate).toHaveBeenCalledWith('Hello friend');
        expect(mocks.speakText).toHaveBeenCalledWith(
          expect.objectContaining({
            text: 'Hola amigo',
            language: 'es',
          }),
        );
        expect(mocks.waitForSpeechActivity).toHaveBeenCalledTimes(1);
        expect(secondTurnStarted).toBe(true);
      },
      { timeout: 3000 },
    );

    const stopLiveBtn = screen.getByRole('button', { name: /stop live/i });
    fireEvent.click(stopLiveBtn);
    expect(mocks.stopSpeaking).toHaveBeenCalled();
  });

  it('recovers from transient server_disconnected errors without aborting Live Conversation', async () => {
    let dictationTurn = 0;
    let recoveredTurnStarted = false;

    mocks.startUnifiedDictation.mockImplementation(async (opts) => {
      dictationTurn += 1;
      const turn = dictationTurn;
      if (turn === 1) {
        queueMicrotask(() =>
          opts.onAutoError?.('Speech recognition service temporarily disconnected.', 'server_disconnected'),
        );
      } else {
        recoveredTurnStarted = true;
      }
      return {
        stop: async () => '',
        cancel: () => undefined,
      };
    });

    let waitCalls = 0;
    mocks.waitForSpeechActivity.mockImplementation(async ({ signal }: { signal?: AbortSignal }) => {
      waitCalls += 1;
      if (waitCalls === 1) {
        return true;
      }
      return new Promise<boolean>((resolve) => {
        signal?.addEventListener('abort', () => resolve(false), { once: true });
      });
    });

    render(
      <TranslatePane
        editorText=""
        sourceText=""
        onChangeSourceText={() => undefined}
        sourceLang="he"
        targetLang="en"
        onChangeSourceLang={() => undefined}
        onChangeTargetLang={() => undefined}
        onSwapLanguages={() => undefined}
        onTranslate={async () => 'Hello'}
        isTranslating={false}
        translatedText=""
        alternatives={[]}
        detectedSourceLang={null}
        attribution={null}
        translateError={null}
        translateProviderId="gemini-translate"
        offlineOnly={false}
        onReplaceEditorText={() => undefined}
        onOpenSettings={() => undefined}
        uiStrings={getUiStrings('en')}
        onTranscribeAudio={async () => ({ ok: true, text: '' })}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^live$/i }));
    });

    await waitFor(
      () => {
        expect(mocks.waitForSpeechActivity).toHaveBeenCalledTimes(1);
        expect(recoveredTurnStarted).toBe(true);
      },
      { timeout: 3000 },
    );
    expect(screen.queryByText(/disconnected/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /stop live/i }));
  });

  it('auto-detects spoken language and switches translation direction back and forth in Live Conversation', async () => {
    let turn = 0;

    mocks.startUnifiedDictation.mockImplementation(async (opts) => {
      turn += 1;
      const current = turn;
      if (current === 1 || current === 2) {
        queueMicrotask(() => opts.onSpeechPause?.());
      }
      return {
        stop: async () => {
          if (current === 1) return 'does the translation switchs languages?';
          if (current === 2) return 'כן, זה מחליף שפות אוטומטית';
          return '';
        },
        cancel: () => undefined,
      };
    });

    mocks.speakText.mockImplementation(async (opts) => {
      queueMicrotask(() => opts.onEnd?.());
    });

    let waitCalls = 0;
    mocks.waitForSpeechActivity.mockImplementation(async ({ signal }: { signal?: AbortSignal }) => {
      waitCalls += 1;
      if (waitCalls <= 2) {
        return true;
      }
      return new Promise<boolean>((resolve) => {
        signal?.addEventListener('abort', () => resolve(false), { once: true });
      });
    });

    const onChangeLanguagePair = vi.fn();
    const onTranslate = vi.fn(
      async (_text?: string, langs?: { sourceLang?: string; targetLang?: string }) =>
        langs?.targetLang === 'he'
          ? 'האם התרגום מחליף שפות?'
          : 'Yes, it switches languages automatically',
    );

    render(
      <TranslatePane
        editorText=""
        sourceText=""
        onChangeSourceText={() => undefined}
        sourceLang="he"
        targetLang="en"
        onChangeSourceLang={() => undefined}
        onChangeTargetLang={() => undefined}
        onChangeLanguagePair={onChangeLanguagePair}
        onSwapLanguages={() => undefined}
        onTranslate={onTranslate}
        isTranslating={false}
        translatedText=""
        alternatives={[]}
        detectedSourceLang={null}
        attribution={null}
        translateError={null}
        translateProviderId="gemini-translate"
        offlineOnly={false}
        onReplaceEditorText={() => undefined}
        onOpenSettings={() => undefined}
        uiStrings={getUiStrings('en')}
        onTranscribeAudio={async () => ({ ok: true, text: '' })}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^live$/i }));
    });

    await waitFor(
      () => {
        expect(onChangeLanguagePair).toHaveBeenNthCalledWith(1, 'en', 'he');
        expect(onTranslate).toHaveBeenNthCalledWith(1, 'does the translation switchs languages?', {
          sourceLang: 'en',
          targetLang: 'he',
        });
        expect(mocks.speakText).toHaveBeenNthCalledWith(
          1,
          expect.objectContaining({
            text: 'האם התרגום מחליף שפות?',
            language: 'he',
          }),
        );

        expect(onChangeLanguagePair).toHaveBeenNthCalledWith(2, 'he', 'en');
        expect(onTranslate).toHaveBeenNthCalledWith(2, 'כן, זה מחליף שפות אוטומטית', {
          sourceLang: 'he',
          targetLang: 'en',
        });
        expect(mocks.speakText).toHaveBeenNthCalledWith(
          2,
          expect.objectContaining({
            text: 'Yes, it switches languages automatically',
            language: 'en',
          }),
        );
      },
      { timeout: 3000 },
    );

    expect(mocks.startUnifiedDictation).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        language: 'he',
        alternateLanguages: ['en'],
        sttLanguageOverride: 'auto',
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: /stop live/i }));
  });

  it('replaces selected text or inserts dictated words at a middle cursor in both EditorPane and TranslatePane', async () => {
    let dictateCount = 0;
    mocks.startUnifiedDictation.mockImplementation(async (opts) => {
      dictateCount += 1;
      const num = dictateCount;
      queueMicrotask(() => {
        opts.onAutoResult?.(num === 1 ? 'wonderful' : 'dear');
      });
      return {
        stop: async () => '',
        cancel: () => undefined,
      };
    });

    const onChangeEditor = vi.fn();
    const { unmount } = render(
      <EditorPane
        text="Hello bad world."
        onChangeText={onChangeEditor}
        checkLanguage="en-US"
        onChangeCheckLanguage={() => undefined}
        languages={[{ code: 'en-US', name: 'English (US)' }]}
        issues={[]}
        selectedIssueId={null}
        onSelectIssue={() => undefined}
        onAcceptSuggestion={() => undefined}
        onDismissIssue={() => undefined}
        onCheckText={() => undefined}
        isChecking={false}
        canUndo={false}
        canRedo={false}
        undoCount={0}
        onUndo={() => undefined}
        onRedo={() => undefined}
        onLoadSample={() => undefined}
        onClearText={() => undefined}
        fontSize="medium"
        checkProviderId="local-basic"
        offlineOnly={false}
        uiStrings={getUiStrings('en')}
        onTranscribeAudio={async () => ({ ok: true, text: '' })}
      />,
    );

    const editorTa = screen.getByLabelText('Document editor') as HTMLTextAreaElement;
    editorTa.setSelectionRange(6, 9); // "bad"
    fireEvent.select(editorTa);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /start voice dictation/i }));
    });
    await waitFor(() => {
      expect(onChangeEditor).toHaveBeenCalledWith('Hello wonderful world.');
    });
    unmount();

    const onChangeSource = vi.fn();
    render(
      <TranslatePane
        editorText=""
        sourceText="Hello world."
        onChangeSourceText={onChangeSource}
        sourceLang="en"
        targetLang="he"
        onChangeSourceLang={() => undefined}
        onChangeTargetLang={() => undefined}
        onSwapLanguages={() => undefined}
        onTranslate={() => undefined}
        isTranslating={false}
        translatedText=""
        alternatives={[]}
        detectedSourceLang={null}
        attribution={null}
        translateError={null}
        translateProviderId="gemini-translate"
        offlineOnly={false}
        onReplaceEditorText={() => undefined}
        onOpenSettings={() => undefined}
        uiStrings={getUiStrings('en')}
        onTranscribeAudio={async () => ({ ok: true, text: '' })}
      />,
    );

    const translateTa = screen.getByLabelText('Translation source text') as HTMLTextAreaElement;
    translateTa.setSelectionRange(6, 6); // Between "Hello " and "world."
    fireEvent.click(translateTa);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /dictate source text/i }));
    });
    await waitFor(() => {
      expect(onChangeSource).toHaveBeenCalledWith('Hello dear world.');
    });
  });

  it('auto-continues list formatting on Enter in both EditorPane and TranslatePane', () => {
    const onChangeEditor = vi.fn();
    const { unmount } = render(
      <EditorPane
        text="1. First item"
        onChangeText={onChangeEditor}
        checkLanguage="en-US"
        onChangeCheckLanguage={() => undefined}
        languages={[{ code: 'en-US', name: 'English (US)' }]}
        issues={[]}
        selectedIssueId={null}
        onSelectIssue={() => undefined}
        onAcceptSuggestion={() => undefined}
        onDismissIssue={() => undefined}
        onCheckText={() => undefined}
        isChecking={false}
        canUndo={false}
        canRedo={false}
        undoCount={0}
        onUndo={() => undefined}
        onRedo={() => undefined}
        onLoadSample={() => undefined}
        onClearText={() => undefined}
        fontSize="medium"
        checkProviderId="local-basic"
        offlineOnly={false}
        uiStrings={getUiStrings('en')}
      />,
    );

    const editorTa = screen.getByLabelText('Document editor') as HTMLTextAreaElement;
    editorTa.setSelectionRange(13, 13);
    fireEvent.keyDown(editorTa, { key: 'Enter' });
    expect(onChangeEditor).toHaveBeenCalledWith('1. First item\n2. ');
    unmount();

    const onChangeSource = vi.fn();
    render(
      <TranslatePane
        editorText=""
        sourceText="- Bullet one"
        onChangeSourceText={onChangeSource}
        sourceLang="en"
        targetLang="he"
        onChangeSourceLang={() => undefined}
        onChangeTargetLang={() => undefined}
        onSwapLanguages={() => undefined}
        onTranslate={() => undefined}
        isTranslating={false}
        translatedText=""
        alternatives={[]}
        detectedSourceLang={null}
        attribution={null}
        translateError={null}
        translateProviderId="gemini-translate"
        offlineOnly={false}
        onReplaceEditorText={() => undefined}
        onOpenSettings={() => undefined}
        uiStrings={getUiStrings('en')}
      />,
    );

    const translateTa = screen.getByLabelText('Translation source text') as HTMLTextAreaElement;
    translateTa.setSelectionRange(12, 12);
    fireEvent.keyDown(translateTa, { key: 'Enter' });
    expect(onChangeSource).toHaveBeenCalledWith('- Bullet one\n- ');
  });
});
