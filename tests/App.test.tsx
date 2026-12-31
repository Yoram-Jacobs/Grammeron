// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import type { GrammeronBridge } from '../src/services/bridge';
import { DEFAULT_CHECK_LANGUAGES } from '../src/shared/languages';
import { runLocalBasicCheck } from '../src/shared/localChecker';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/shared/types';

function createMockBridge(overrides: Partial<GrammeronBridge> = {}): GrammeronBridge {
  let savedSettings: AppSettings = { ...DEFAULT_SETTINGS };

  return {
    async checkText(req) {
      return {
        ok: true,
        providerId: 'languagetool-public',
        providerLabel: 'LanguageTool Public API',
        isExternal: true,
        issues: [
          {
            id: 'lt-1',
            category: 'spelling',
            ruleId: 'MORFOLOGIK',
            ruleDescription: 'Spelling',
            message: 'Possible spelling mistake found.',
            offset: 0,
            length: 3,
            originalText: req.text.slice(0, 3),
            replacements: ['The'],
            status: 'open',
          },
          {
            id: 'lt-2',
            category: 'grammar',
            ruleId: 'A_AN',
            ruleDescription: 'Article agreement',
            message: 'Use "an" before "apple".',
            offset: 12,
            length: 1,
            originalText: req.text.slice(12, 13),
            replacements: ['an'],
            status: 'open',
          },
        ],
      };
    },
    async translateText(req) {
      return {
        ok: true,
        providerId: 'mymemory-public',
        providerLabel: 'MyMemory Public API',
        isExternal: true,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        translatedText: 'Hola mundo',
        attribution: 'Translated using MyMemory public API.',
      };
    },
    async listCheckLanguages() {
      return DEFAULT_CHECK_LANGUAGES;
    },
    async getSettings() {
      return { ...savedSettings };
    },
    async saveSettings(next) {
      savedSettings = { ...next };
      return { ...savedSettings };
    },
    async testConnection() {
      return { ok: true, providerLabel: 'Test', latencyMs: 12, message: 'Connected.' };
    },
    async copyText() {
      return true;
    },
    async openExternal() {
      return true;
    },
    async getOllamaStatus() {
      return { installed: true, running: true, models: ['qwen2.5:3b'] };
    },
    async ensureOllamaRunning() {
      return {
        ok: true,
        status: { installed: true, running: true, models: ['qwen2.5:3b'] },
        message: 'Ollama is running.',
      };
    },
    async installOllama() {
      return { ok: true, message: 'Ollama installed.' };
    },
    async pullOllamaModel() {
      return { ok: true, message: 'Model ready.' };
    },
    onOllamaPullProgress() {
      return () => undefined;
    },
    async transcribeAudio() {
      return { ok: true, text: 'Dictated sample text.', providerLabel: 'Test STT' };
    },
    ...overrides,
  };
}

describe('Grammeron App UI', () => {
  it('checks text, applies single suggestion, shifts subsequent issues, and supports Undo', async () => {
    const bridge = createMockBridge();
    render(<App bridge={bridge} initialText="Teh cat ate a apple." />);

    const editor = screen.getByLabelText('Document editor') as HTMLTextAreaElement;
    expect(editor.value).toBe('Teh cat ate a apple.');

    fireEvent.click(screen.getByRole('button', { name: /check text/i }));

    await waitFor(() => {
      expect(screen.getByText('Possible spelling mistake found.')).toBeInTheDocument();
      expect(screen.getByText('Use "an" before "apple".')).toBeInTheDocument();
    });

    // Accept the first suggestion ('Teh' -> 'The')
    const acceptButtons = screen.getAllByRole('button', { name: /^accept$/i });
    fireEvent.click(acceptButtons[0]);

    expect(editor.value).toBe('The cat ate a apple.');

    // Accept the second suggestion ('a' -> 'an')
    const remainingAccept = screen.getByRole('button', { name: /^accept$/i });
    fireEvent.click(remainingAccept);
    expect(editor.value).toBe('The cat ate an apple.');

    // Undo once restores 'The cat ate a apple.' and the second open issue
    fireEvent.click(screen.getByRole('button', { name: /undo edit/i }));
    expect(editor.value).toBe('The cat ate a apple.');
    expect(screen.getByText('Use "an" before "apple".')).toBeInTheDocument();

    // Undo again restores 'Teh cat ate a apple.'
    fireEvent.click(screen.getByRole('button', { name: /undo edit/i }));
    expect(editor.value).toBe('Teh cat ate a apple.');
  });

  it('dismisses an issue without modifying the editor text', async () => {
    const bridge = createMockBridge();
    render(<App bridge={bridge} initialText="Teh cat ate a apple." />);
    const editor = screen.getByLabelText('Document editor') as HTMLTextAreaElement;

    fireEvent.click(screen.getByRole('button', { name: /check text/i }));
    await waitFor(() => {
      expect(screen.getByText('Possible spelling mistake found.')).toBeInTheDocument();
    });

    const dismissButtons = screen.getAllByRole('button', { name: /^dismiss$/i });
    fireEvent.click(dismissButtons[0]);

    expect(editor.value).toBe('Teh cat ate a apple.');
    expect(screen.queryByText('Possible spelling mistake found.')).not.toBeInTheDocument();
  });

  it('applies all suggestions at once and reverses all of them with one Undo', async () => {
    const bridge = createMockBridge();
    render(<App bridge={bridge} initialText="Teh cat ate a apple." />);
    const editor = screen.getByLabelText('Document editor') as HTMLTextAreaElement;

    fireEvent.click(screen.getByRole('button', { name: /check text/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /apply all \(2\)/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /apply all \(2\)/i }));
    expect(editor.value).toBe('The cat ate an apple.');
    expect(screen.getByText('All issues resolved')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /undo edit/i }));
    expect(editor.value).toBe('Teh cat ate a apple.');
  });

  it('handles network errors gracefully and lets user switch to Offline Local Checker', async () => {
    const bridge = createMockBridge({
      async checkText(req) {
        if (req.settings?.checkProvider === 'local-basic') {
          return runLocalBasicCheck(req.text, req.language);
        }
        return {
          ok: false,
          providerId: 'languagetool-public',
          providerLabel: 'LanguageTool Public API',
          isExternal: true,
          issues: [],
          error: {
            code: 'network_error',
            message: 'Could not reach LanguageTool.',
            actionHint: 'Switch to Offline Local Checker.',
          },
        };
      },
    });

    render(<App bridge={bridge} initialText="Teh team recieved alot." />);
    fireEvent.click(screen.getByRole('button', { name: /check text/i }));

    await waitFor(() => {
      expect(screen.getByText('Could not reach LanguageTool.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /use offline local checker/i }));

    await waitFor(() => {
      expect(screen.getByText(/Checked via Built-in Local Basic Checker/i)).toBeInTheDocument();
    });
  });

  it('translates text in Translate tab without altering main editor text unless explicitly replaced', async () => {
    const bridge = createMockBridge();
    render(<App bridge={bridge} initialText="Hello world" />);

    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));

    const sourceInput = screen.getByLabelText('Translation source text') as HTMLTextAreaElement;
    expect(sourceInput.value).toBe('Hello world');
    expect(screen.queryByRole('button', { name: /^translate$/i })).not.toBeInTheDocument();

    await waitFor(
      () => {
        const output = screen.getByLabelText('Translated output') as HTMLTextAreaElement;
        expect(output.value).toBe('Hola mundo');
      },
      { timeout: 2000 },
    );

    // Switch back to Write & Check: original editor text is untouched!
    fireEvent.click(screen.getByRole('tab', { name: /write & check/i }));
    const editor = screen.getByLabelText('Document editor') as HTMLTextAreaElement;
    expect(editor.value).toBe('Hello world');

    // Clear in Translate clears translation source & output without touching main editor text
    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));
    fireEvent.click(screen.getByRole('button', { name: /^clear$/i }));
    expect((screen.getByLabelText('Translation source text') as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByLabelText('Translated output')).not.toBeInTheDocument();

    // Restore translation and test Replace Editor Text + Undo
    fireEvent.change(screen.getByLabelText('Translation source text'), {
      target: { value: 'Hello world' },
    });
    await waitFor(
      () => {
        expect((screen.getByLabelText('Translated output') as HTMLTextAreaElement).value).toBe(
          'Hola mundo',
        );
      },
      { timeout: 2000 },
    );

    // Explicitly replace editor text from translation and verify Undo restores original
    fireEvent.click(screen.getByRole('button', { name: /replace editor text/i }));
    fireEvent.click(screen.getByRole('tab', { name: /write & check/i }));

    expect((screen.getByLabelText('Document editor') as HTMLTextAreaElement).value).toBe(
      'Hola mundo',
    );

    fireEvent.click(screen.getByRole('button', { name: /undo edit/i }));
    expect((screen.getByLabelText('Document editor') as HTMLTextAreaElement).value).toBe(
      'Hello world',
    );
  });

  it('opens Settings modal, toggles Offline-Only Mode, and saves via bridge', async () => {
    const saveSpy = vi.fn(async (next: AppSettings) => next);
    const bridge = createMockBridge({ saveSettings: saveSpy });

    render(<App bridge={bridge} />);

    fireEvent.click(screen.getByRole('button', { name: /open settings/i }));
    const offlineCheckbox = screen.getByLabelText(/offline-only mode/i);
    fireEvent.click(offlineCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /save settings/i }));

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ offlineOnly: true }));
    });
    expect(screen.getByText(/Offline-Only Mode/i)).toBeInTheDocument();
    expect(screen.queryByTitle(/configure providers and privacy settings/i)).not.toBeInTheDocument();
  });

  it('copies editor text using Electron bridge when available and shows Copied state', async () => {
    const copySpy = vi.fn(async () => true);
    const originalGrammeron = (window as unknown as { grammeron?: unknown }).grammeron;
    (window as unknown as { grammeron?: { copyText: typeof copySpy } }).grammeron = {
      copyText: copySpy,
    };

    try {
      const bridge = createMockBridge();
      render(<App bridge={bridge} initialText="Copy this exact sentence." />);

      fireEvent.click(screen.getByRole('button', { name: /copy document text/i }));

      await waitFor(() => {
        expect(copySpy).toHaveBeenCalledWith('Copy this exact sentence.');
        expect(screen.getByText('Copied')).toBeInTheDocument();
      });
    } finally {
      (window as unknown as { grammeron?: unknown }).grammeron = originalGrammeron;
    }
  });

  it('renders inline underlines and applies a fix from the hover popover', async () => {
    const bridge = createMockBridge();
    render(<App bridge={bridge} initialText="Teh cat ate a apple." />);

    fireEvent.click(screen.getByRole('button', { name: /check text/i }));

    await waitFor(() => {
      expect(document.querySelector('mark[data-issue-id="lt-1"]')).toHaveClass('category-spelling');
      expect(document.querySelector('mark[data-issue-id="lt-2"]')).toHaveClass('category-grammar');
    });

    const contextButton = screen.getByRole('button', { name: 'Teh' });
    fireEvent.mouseEnter(contextButton);

    const dialog = await screen.findByRole('dialog', { name: /writing suggestion/i });
    expect(dialog).toHaveTextContent('Possible spelling mistake found.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'The' }));

    expect((screen.getByLabelText('Document editor') as HTMLTextAreaElement).value).toBe(
      'The cat ate a apple.',
    );
  });

  it('shows Gemini API key instructions and Ollama auto-start/download controls in Settings', async () => {
    const openExternalSpy = vi.fn(async () => true);
    const ensureSpy = vi.fn(async () => ({
      ok: true,
      status: { installed: true, running: true, models: ['qwen2.5:3b'] },
      message: 'Ollama started.',
    }));
    const bridge = createMockBridge({
      openExternal: openExternalSpy,
      getOllamaStatus: async () => ({ installed: true, running: false, models: [] }),
      ensureOllamaRunning: ensureSpy,
    });

    render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('button', { name: /open settings/i }));

    const checkerSelect = screen.getByLabelText(/active checker/i);
    fireEvent.change(checkerSelect, { target: { value: 'gemini-check' } });

    const studioLink = screen.getByRole('button', { name: /google ai studio/i });
    fireEvent.click(studioLink);
    expect(openExternalSpy).toHaveBeenCalledWith('https://aistudio.google.com/apikey');

    fireEvent.change(checkerSelect, { target: { value: 'local-ollama' } });
    await waitFor(() => {
      expect(ensureSpy).toHaveBeenCalled();
      expect(screen.getByText(/Ollama is running/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /how to use/i }));
    expect(screen.getByRole('dialog', { name: /how to use grammeron/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /got it/i }));
    expect(screen.queryByRole('dialog', { name: /how to use grammeron/i })).not.toBeInTheDocument();
  });

  it('switches interface language from the globe dropdown menu', async () => {
    const saveSpy = vi.fn(async (next: AppSettings) => next);
    const bridge = createMockBridge({ saveSettings: saveSpy });

    const { container } = render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('button', { name: /interface language/i }));

    const hebrewOption = screen.getByRole('menuitemradio', { name: 'עברית' });
    fireEvent.click(hebrewOption);

    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ uiLanguage: 'he' }));
    });
    expect(container.querySelector('.app-shell')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: /open settings/i })).toHaveTextContent('הגדרות');
  });

  it('omits redundant local-until text in Editor and Translator when cloud providers are active', async () => {
    const bridge = createMockBridge({
      getSettings: async () => ({
        ...DEFAULT_SETTINGS,
        checkProvider: 'gemini-check',
        translateProvider: 'gemini-translate',
        offlineOnly: false,
      }),
    });

    render(<App bridge={bridge} />);

    await waitFor(() => {
      expect(screen.getByText(/Google Gemini AI/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Local until checked/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Check Text →/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));
    await waitFor(() => {
      expect(screen.getByText(/Google Gemini AI/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Requires network/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Text stays local until you click/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Translate →/i)).not.toBeInTheDocument();
  });

  it('sets lang="he" and dir="rtl" on Hebrew translation output for proper font rendering', async () => {
    const bridge = createMockBridge({
      translateText: async (req) => ({
        ok: true,
        providerId: 'gemini-translate',
        providerLabel: 'Google Gemini (gemini-3.8-flash)',
        isExternal: true,
        sourceLang: req.sourceLang,
        targetLang: req.targetLang,
        translatedText: 'הצללה עקיפה',
      }),
    });

    render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));
    fireEvent.change(screen.getByLabelText(/target language/i), { target: { value: 'he' } });
    fireEvent.change(screen.getByLabelText(/translation source text/i), {
      target: { value: 'fold indirect AO' },
    });

    const output = await screen.findByLabelText(/translated output/i, {}, { timeout: 2000 });
    expect(output).toHaveAttribute('lang', 'he');
    expect(output).toHaveAttribute('dir', 'rtl');
    expect(output).toHaveValue('הצללה עקיפה');
  });

  it('reads aloud in Editor and Translator using Web SpeechSynthesis and supports Stop', async () => {
    const synthMock = {
      speaking: false,
      pending: false,
      speak: vi.fn((_u: unknown) => {
        synthMock.speaking = true;
      }),
      cancel: vi.fn(() => {
        synthMock.speaking = false;
      }),
      getVoices: () => [],
    };
    const speakMock = synthMock.speak;
    const cancelMock = synthMock.cancel;
    class MockUtterance {
      text: string;
      lang = '';
      rate = 1;
      voice: SpeechSynthesisVoice | null = null;
      onboundary: ((ev: { name?: string; charIndex: number; charLength?: number }) => void) | null =
        null;
      onend: (() => void) | null = null;
      onerror: ((ev: { error?: string }) => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    vi.stubGlobal('SpeechSynthesisUtterance', MockUtterance);
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: synthMock,
    });

    try {
      const bridge = createMockBridge();
      const saveSpy = vi.spyOn(bridge, 'saveSettings');
      const { container } = render(<App bridge={bridge} />);

      const editorReadBtn = screen.getByRole('button', { name: /read aloud/i });
      expect(editorReadBtn).toBeDisabled();

      const speedSelect = screen.getByLabelText(/reading speed/i);
      fireEvent.change(speedSelect, { target: { value: '1.5' } });
      await waitFor(() => {
        expect(saveSpy).toHaveBeenCalledWith(expect.objectContaining({ ttsRate: 1.5 }));
      });

      fireEvent.change(screen.getByLabelText(/document editor/i), {
        target: { value: 'Hello Grammeron!' },
      });
      expect(editorReadBtn).not.toBeDisabled();

      fireEvent.click(editorReadBtn);
      await waitFor(() => {
        expect(speakMock).toHaveBeenCalledTimes(1);
      });
      const firstUtterance = speakMock.mock.calls[0][0] as MockUtterance;
      expect(firstUtterance.text).toBe('Hello Grammeron!');
      expect(firstUtterance.rate).toBe(1.5);

      await waitFor(() => {
        expect(container.querySelector('[data-spoken-word="true"]')).toHaveTextContent('Hello');
      });

      act(() => {
        firstUtterance.onboundary?.({ name: 'word', charIndex: 6, charLength: 9 });
      });
      await waitFor(() => {
        expect(container.querySelector('[data-spoken-word="true"]')).toHaveTextContent('Grammeron');
      });

      const stopBtn = screen.getByRole('button', { name: /^stop$/i });
      fireEvent.click(stopBtn);
      await waitFor(() => {
        expect(cancelMock).toHaveBeenCalled();
      });
      expect(container.querySelector('[data-spoken-word="true"]')).toBeNull();

      fireEvent.click(screen.getByRole('tab', { name: /translate/i }));
      fireEvent.change(screen.getByLabelText(/translation source text/i), {
        target: { value: 'Hello world' },
      });
      await screen.findByDisplayValue('Hola mundo', {}, { timeout: 2000 });

      const readOutputBtn = screen.getByRole('button', { name: /read aloud translation/i });
      fireEvent.click(readOutputBtn);
      await waitFor(() => {
        expect(speakMock).toHaveBeenCalledTimes(2);
      });
      const outUtterance = speakMock.mock.calls[1][0] as MockUtterance;
      expect(outUtterance.text).toBe('Hola mundo');
      act(() => {
        outUtterance.onboundary?.({ name: 'word', charIndex: 5, charLength: 5 });
      });
      await waitFor(() => {
        expect(container.querySelector('[data-spoken-word="true"]')).toHaveTextContent('mundo');
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('auto-expands textareas on compact mobile viewports and resets on desktop', async () => {
    const { syncTextareaAutoHeight } = await import('../src/utils/textareaAutoSize');
    const ta = document.createElement('textarea');
    let clientH = 220;
    let scrollH = 410;
    Object.defineProperty(ta, 'clientHeight', { get: () => clientH });
    Object.defineProperty(ta, 'scrollHeight', { get: () => scrollH });

    const origW = window.innerWidth;
    const origH = window.innerHeight;
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe('410px');
      expect(ta.style.overflowY).toBe('auto');

      // Caps very long text at 58% viewport height with scroll
      scrollH = 900;
      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe(`${Math.round(844 * 0.58)}px`);
      expect(ta.style.overflowY).toBe('auto');

      // Resets height to CSS baseline when text fits inside min-height while keeping scroll enabled
      scrollH = 140;
      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe('');
      expect(ta.style.overflowY).toBe('auto');

      // Clears inline overrides on wide desktop viewports
      scrollH = 410;
      syncTextareaAutoHeight(ta);
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe('');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
    }
  });

  it('reports Android/mobile platform hints in mobile bridge when running outside desktop', async () => {
    const { createGrammeronBridge } = await import('../src/services/bridge');

    const origGrammeron = window.grammeron;
    delete window.grammeron;
    try {
      const bridge = createGrammeronBridge();

      const ollamaMobile = await bridge.ensureOllamaRunning();
      expect(ollamaMobile.ok).toBe(false);
      expect(ollamaMobile.message).toContain('On mobile,');

      const sttAndroid = await bridge.transcribeAudio({
        audioBase64: 'AAAA',
        mimeType: 'audio/webm',
        language: 'en',
        settings: { ...DEFAULT_SETTINGS },
      });
      expect(sttAndroid.ok).toBe(false);
      expect(sttAndroid.error?.message).toContain('On Android,');
    } finally {
      window.grammeron = origGrammeron;
    }
  });

  it('translates automatically while typing and clears output when source is emptied', async () => {
    const translateSpy = vi.fn(async (req: { text: string; sourceLang: string; targetLang: string }) => ({
      ok: true,
      providerId: 'mymemory-public' as const,
      providerLabel: 'MyMemory Public API',
      isExternal: true,
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      translatedText: `TR:${req.text}`,
    }));
    const bridge = createMockBridge({ translateText: translateSpy });

    render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));

    const sourceInput = screen.getByLabelText('Translation source text');
    fireEvent.change(sourceInput, { target: { value: 'Good morning' } });

    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledWith(
          expect.objectContaining({ text: 'Good morning' }),
        );
        expect(screen.getByLabelText('Translated output')).toHaveValue('TR:Good morning');
      },
      { timeout: 2000 },
    );

    fireEvent.change(sourceInput, { target: { value: '' } });
    await waitFor(() => {
      expect(screen.queryByLabelText('Translated output')).not.toBeInTheDocument();
    });
  });

  it('translates only newly added words incrementally, restores deleted checkpoints without API calls, and checks full sentence context at punctuation', async () => {
    const translateSpy = vi.fn(async (req: { text: string; sourceLang: string; targetLang: string }) => ({
      ok: true,
      providerId: 'mymemory-public' as const,
      providerLabel: 'MyMemory Public API',
      isExternal: true,
      sourceLang: req.sourceLang,
      targetLang: req.targetLang,
      translatedText:
        req.text === 'Good morning friend.' ? 'FULL(Good morning friend.)' : `T(${req.text})`,
    }));
    const bridge = createMockBridge({ translateText: translateSpy });

    render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));

    const sourceInput = screen.getByLabelText('Translation source text');

    // 1. Initial phrase
    fireEvent.change(sourceInput, { target: { value: 'Good morning' } });
    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledTimes(1);
        expect(translateSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ text: 'Good morning' }),
        );
        expect(screen.getByLabelText('Translated output')).toHaveValue('T(Good morning)');
      },
      { timeout: 2000 },
    );

    // 2. Append word -> sends ONLY "friend", not "Good morning friend"
    fireEvent.change(sourceInput, { target: { value: 'Good morning friend' } });
    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledTimes(2);
        expect(translateSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ text: 'friend' }),
        );
        expect(screen.getByLabelText('Translated output')).toHaveValue('T(Good morning) T(friend)');
      },
      { timeout: 2000 },
    );

    // 3. Complete sentence with "." -> re-checks full sentence context
    fireEvent.change(sourceInput, { target: { value: 'Good morning friend.' } });
    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledTimes(3);
        expect(translateSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ text: 'Good morning friend.' }),
        );
        expect(screen.getByLabelText('Translated output')).toHaveValue(
          'FULL(Good morning friend.)',
        );
      },
      { timeout: 2000 },
    );

    // 4. Start sentence 2 -> sends ONLY "How", preserving approved sentence 1
    fireEvent.change(sourceInput, { target: { value: 'Good morning friend. How' } });
    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledTimes(4);
        expect(translateSpy).toHaveBeenLastCalledWith(
          expect.objectContaining({ text: 'How' }),
        );
        expect(screen.getByLabelText('Translated output')).toHaveValue(
          'FULL(Good morning friend.) T(How)',
        );
      },
      { timeout: 2000 },
    );

    // 5. Delete sentence 2 back to locked sentence 1 -> restores with 0 additional API calls
    fireEvent.change(sourceInput, { target: { value: 'Good morning friend.' } });
    await waitFor(() => {
      expect(screen.getByLabelText('Translated output')).toHaveValue(
        'FULL(Good morning friend.)',
      );
    });
    expect(translateSpy).toHaveBeenCalledTimes(4);
  });

  it('keeps existing translated text visible without clearing the window while incremental translation is in-flight', async () => {
    let resolveSecondCall!: (res: {
      ok: true;
      providerId: 'mymemory-public';
      providerLabel: string;
      isExternal: true;
      sourceLang: string;
      targetLang: string;
      translatedText: string;
    }) => void;

    let callIndex = 0;
    const translateSpy = vi.fn(
      (req: { text: string; sourceLang: string; targetLang: string }) => {
        callIndex += 1;
        if (callIndex === 1) {
          return Promise.resolve({
            ok: true,
            providerId: 'mymemory-public' as const,
            providerLabel: 'MyMemory Public API',
            isExternal: true,
            sourceLang: req.sourceLang,
            targetLang: req.targetLang,
            translatedText: `T(${req.text})`,
          });
        }
        return new Promise<{
          ok: true;
          providerId: 'mymemory-public';
          providerLabel: string;
          isExternal: true;
          sourceLang: string;
          targetLang: string;
          translatedText: string;
        }>((resolve) => {
          resolveSecondCall = resolve;
        });
      },
    );
    const bridge = createMockBridge({ translateText: translateSpy });

    render(<App bridge={bridge} />);
    fireEvent.click(screen.getByRole('tab', { name: /translate/i }));
    const sourceInput = screen.getByLabelText('Translation source text');

    fireEvent.change(sourceInput, { target: { value: 'Good morning' } });
    await waitFor(
      () => {
        expect(screen.getByLabelText('Translated output')).toHaveValue('T(Good morning)');
      },
      { timeout: 2000 },
    );

    // Add word and wait until the second translation request starts and stays pending
    fireEvent.change(sourceInput, { target: { value: 'Good morning friend' } });
    await waitFor(
      () => {
        expect(translateSpy).toHaveBeenCalledTimes(2);
      },
      { timeout: 2000 },
    );

    // Existing translation MUST remain visible instead of clearing to an empty loading spinner!
    expect(screen.getByLabelText('Translated output')).toHaveValue('T(Good morning)');

    await act(async () => {
      resolveSecondCall({
        ok: true,
        providerId: 'mymemory-public',
        providerLabel: 'MyMemory Public API',
        isExternal: true,
        sourceLang: 'en',
        targetLang: 'es',
        translatedText: 'T(friend)',
      });
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Translated output')).toHaveValue('T(Good morning) T(friend)');
    });
  });

  it('expands smoothly from a compact 2-line mobile baseline as text height grows', async () => {
    const { syncTextareaAutoHeight } = await import('../src/utils/textareaAutoSize');
    const ta = document.createElement('textarea');
    const clientH = 78;
    let scrollH = 78;
    Object.defineProperty(ta, 'clientHeight', { get: () => clientH });
    Object.defineProperty(ta, 'scrollHeight', { get: () => scrollH });

    const origW = window.innerWidth;
    const origH = window.innerHeight;
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe('');

      scrollH = 160;
      syncTextareaAutoHeight(ta);
      expect(ta.style.height).toBe('160px');
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
    }
  });

  it('checks only newly added sentences incrementally while typing in Write & Check, and improves phrasing when Check Text is clicked after errors are resolved', async () => {
    const checkCalls: Array<{ text: string; mode?: string }> = [];
    const checkSpy = vi.fn(async (req: { text: string; language: string; mode?: 'standard' | 'improve-phrasing' }) => {
      checkCalls.push({ text: req.text, mode: req.mode });
      if (req.mode === 'improve-phrasing') {
        return {
          ok: true,
          providerId: 'gemini-check' as const,
          providerLabel: 'Google Gemini (gemini-3.8-flash)',
          isExternal: true,
          issues: [
            {
              id: 'style-1',
              category: 'style' as const,
              ruleId: 'GEMINI_CHECK',
              ruleDescription: 'Google Gemini style',
              message: 'Clearer phrasing.',
              offset: 0,
              length: req.text.length,
              originalText: req.text,
              replacements: ['The cat ate a crisp apple. Now it sleeps peacefully.'],
              status: 'open' as const,
            },
          ],
        };
      }
      if (req.text.includes('Teh')) {
        const idx = req.text.indexOf('Teh');
        return {
          ok: true,
          providerId: 'gemini-check' as const,
          providerLabel: 'Google Gemini (gemini-3.8-flash)',
          isExternal: true,
          issues: [
            {
              id: `sp-${idx}`,
              category: 'spelling' as const,
              ruleId: 'GEMINI_CHECK',
              ruleDescription: 'Spelling',
              message: 'Fix spelling.',
              offset: idx,
              length: 3,
              originalText: 'Teh',
              replacements: ['The'],
              status: 'open' as const,
            },
          ],
        };
      }
      return {
        ok: true,
        providerId: 'gemini-check' as const,
        providerLabel: 'Google Gemini (gemini-3.8-flash)',
        isExternal: true,
        issues: [],
      };
    });

    const bridge = createMockBridge({ checkText: checkSpy });
    render(<App bridge={bridge} initialText="Teh cat ate." />);
    const editor = screen.getByLabelText('Document editor') as HTMLTextAreaElement;

    // 1. Initial check catches "Teh"
    fireEvent.click(screen.getByRole('button', { name: /check text/i }));
    await waitFor(() => {
      expect(screen.getByText('Fix spelling.')).toBeInTheDocument();
    });
    expect(checkCalls[0]).toEqual({ text: 'Teh cat ate.', mode: undefined });

    // 2. Fix "Teh" -> "The" using Apply All (no open errors remain)
    fireEvent.click(screen.getByRole('button', { name: /apply all/i }));
    expect(editor.value).toBe('The cat ate.');
    expect(screen.getByText('All issues resolved')).toBeInTheDocument();

    // 3. Clicking Check Text again after all errors are corrected requests improve-phrasing!
    fireEvent.click(screen.getByRole('button', { name: /check text/i }));
    await waitFor(() => {
      expect(screen.getByText('Clearer phrasing.')).toBeInTheDocument();
    });
    expect(checkCalls[1]).toEqual({ text: 'The cat ate.', mode: 'improve-phrasing' });

    // 4. Add a second sentence -> auto-check sends ONLY the new sentence, never re-sending "The cat ate."
    fireEvent.change(editor, { target: { value: 'The cat ate. Teh dog ran.' } });
    await waitFor(
      () => {
        expect(checkCalls.length).toBe(3);
      },
      { timeout: 2000 },
    );
    expect(checkCalls[2]).toEqual({ text: 'Teh dog ran.', mode: undefined });
  });
});
