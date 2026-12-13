import { describe, expect, it, vi } from 'vitest';
import {
  sanitizeSettings,
  validateCheckTextRequest,
  validateHttpUrl,
  validateTranslateRequest,
} from '../electron/ipcValidation';
import { dispatchCheckText, dispatchTranslateText } from '../electron/providers';
import { runClaudeCheck, testClaudeConnection } from '../electron/providers/checkClaude';
import { runGeminiCheck, testGeminiConnection } from '../electron/providers/checkGemini';
import { runLanguageToolCheck } from '../electron/providers/checkLanguageTool';
import {
  parseAiIssuesContent,
  runOpenAICheck,
  testOpenAIConnection,
} from '../electron/providers/checkOpenAI';
import { dispatchTranscribeAudio } from '../electron/providers/stt';
import { splitTextIntoSemanticChunks } from '../electron/providers/textChunker';
import { runDeepLTranslate } from '../electron/providers/translateDeepL';
import { runLibreTranslate } from '../electron/providers/translateLibre';
import { runMyMemoryTranslate } from '../electron/providers/translateMyMemory';
import { DEFAULT_SETTINGS } from '../src/shared/types';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('ipcValidation', () => {
  it('allows only http and https URLs', () => {
    expect(validateHttpUrl('https://api.languagetool.org/v2/').valid).toBe(true);
    expect(validateHttpUrl('http://localhost:8010').normalized).toBe('http://localhost:8010');
    expect(validateHttpUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateHttpUrl('file:///etc/passwd').valid).toBe(false);
  });

  it('rejects oversized or malformed IPC payloads', () => {
    expect(validateCheckTextRequest(null).ok).toBe(false);
    expect(validateCheckTextRequest({ text: 'a'.repeat(100_005), language: 'en-US' }).ok).toBe(
      false,
    );
    expect(validateTranslateRequest({ text: 'hi', sourceLang: '', targetLang: 'es' }).ok).toBe(
      false,
    );
  });

  it('sanitizes settings with safe defaults', () => {
    const clean = sanitizeSettings({ checkProvider: 'invalid', offlineOnly: 1 });
    expect(clean.checkProvider).toBe(DEFAULT_SETTINGS.checkProvider);
    expect(clean.offlineOnly).toBe(true);
  });
});

describe('LanguageTool adapter', () => {
  it('parses matches, categorizes issues, and drops out-of-bounds spans', async () => {
    const text = 'Teh cat sat.';
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        language: { code: 'en-US', name: 'English (US)' },
        matches: [
          {
            message: 'Possible spelling mistake found.',
            shortMessage: 'Spelling mistake',
            offset: 0,
            length: 3,
            replacements: [{ value: 'The' }],
            rule: {
              id: 'MORFOLOGIK_RULE_EN_US',
              description: 'Possible spelling mistake',
              issueType: 'misspelling',
              category: { id: 'TYPOS', name: 'Possible Typo' },
            },
          },
          {
            message: 'Out of bounds match should be skipped',
            offset: 99,
            length: 5,
            replacements: [],
          },
        ],
      }),
    );

    const res = await runLanguageToolCheck({
      providerId: 'languagetool-public',
      baseUrl: 'https://api.languagetool.org/v2',
      text,
      language: 'en-US',
      fetchFn,
    });

    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0].category).toBe('spelling');
    expect(res.issues[0].originalText).toBe('Teh');
    expect(res.issues[0].replacements).toEqual(['The']);
  });

  it('handles HTTP 429 rate limits and malformed JSON gracefully', async () => {
    const rateLimited = await runLanguageToolCheck({
      providerId: 'languagetool-public',
      baseUrl: 'https://api.languagetool.org/v2',
      text: 'Hello',
      language: 'en-US',
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response('Too many requests', { status: 429 })),
    });
    expect(rateLimited.ok).toBe(false);
    expect(rateLimited.error?.code).toBe('rate_limited');

    const malformed = await runLanguageToolCheck({
      providerId: 'languagetool-public',
      baseUrl: 'https://api.languagetool.org/v2',
      text: 'Hello',
      language: 'en-US',
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response('not-json', { status: 200 })),
    });
    expect(malformed.ok).toBe(false);
    expect(malformed.error?.code).toBe('malformed_response');
  });

  it('blocks external providers when offlineOnly is true', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const checkRes = await dispatchCheckText(
      'Hello world',
      'en-US',
      { ...DEFAULT_SETTINGS, offlineOnly: true, checkProvider: 'languagetool-public' },
      fetchFn,
    );
    expect(checkRes.ok).toBe(false);
    expect(checkRes.error?.code).toBe('offline_mode');
    expect(fetchFn).not.toHaveBeenCalled();

    const transRes = await dispatchTranslateText(
      'Hello',
      'en',
      'es',
      { ...DEFAULT_SETTINGS, offlineOnly: true, translateProvider: 'mymemory-public' },
      fetchFn,
    );
    expect(transRes.ok).toBe(false);
    expect(transRes.error?.code).toBe('offline_mode');
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('OpenAI-compatible check adapter', () => {
  it('resolves verbatim substrings safely and ignores hallucinated quotes', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                issues: [
                  {
                    category: 'spelling',
                    original: 'writting',
                    replacements: ['writing'],
                    message: 'Typo in "writing".',
                  },
                  {
                    category: 'grammar',
                    original: 'does not exist in text',
                    replacements: ['x'],
                    message: 'Hallucinated span',
                  },
                ],
              }),
            },
          },
        ],
      }),
    );

    const res = await runOpenAICheck({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-6-luna',
      apiKey: 'sk-test',
      text: 'Good writting takes care.',
      language: 'en-US',
      fetchFn,
    });

    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0].offset).toBe(5);
    expect(res.issues[0].originalText).toBe('writting');
    const openaiBody = JSON.parse(String(fetchFn.mock.calls[0]?.[1]?.body ?? '{}'));
    expect(openaiBody.reasoning_effort).toBe('none');
    expect(openaiBody.temperature).toBe(0);
  });

  it('requires API key for non-local OpenAI endpoints', async () => {
    const res = await runOpenAICheck({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-6-luna',
      apiKey: '',
      text: 'Hello world',
      language: 'en-US',
    });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('not_configured');
  });
});

describe('Translation adapters', () => {
  it('rejects auto source language for MyMemory before making a network call', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const res = await runMyMemoryTranslate({
      text: 'Hello',
      sourceLang: 'auto',
      targetLang: 'es',
      fetchFn,
    });
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('unsupported_language');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('translates explicit pairs and chunks long texts for MyMemory', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockJsonResponse({ responseStatus: 200, responseData: { translatedText: 'Primera parte. ' } }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({ responseStatus: 200, responseData: { translatedText: 'Segunda parte.' } }),
      );

    const longText = `${'Sentence one. '.repeat(35)}End.`;
    const res = await runMyMemoryTranslate({
      text: longText,
      sourceLang: 'en',
      targetLang: 'es',
      fetchFn,
    });

    expect(res.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(res.translatedText).toBe('Primera parte. Segunda parte.');
  });

  it('supports LibreTranslate and DeepL adapters with proper error handling', async () => {
    const libreOk = await runLibreTranslate({
      baseUrl: 'http://localhost:5000',
      text: 'Hello',
      sourceLang: 'auto',
      targetLang: 'fr',
      fetchFn: vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          mockJsonResponse({ translatedText: 'Bonjour', detectedLanguage: { language: 'en' } }),
        ),
    });
    expect(libreOk.ok).toBe(true);
    expect(libreOk.translatedText).toBe('Bonjour');
    expect(libreOk.isExternal).toBe(false);

    const deeplAuthFail = await runDeepLTranslate({
      mode: 'free',
      apiKey: 'bad-key',
      text: 'Hello',
      sourceLang: 'en',
      targetLang: 'de',
      fetchFn: vi.fn<typeof fetch>().mockResolvedValue(new Response('Forbidden', { status: 403 })),
    });
    expect(deeplAuthFail.ok).toBe(false);
    expect(deeplAuthFail.error?.code).toBe('auth_error');
  });

  it('does not merge local spelling guesses when LanguageTool Public succeeds', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        language: { detectedLanguage: { code: 'en-US', name: 'English (US)' } },
        matches: [],
      }),
    );

    const res = await dispatchCheckText(
      'Zyzzyva quartz sphinx.',
      'en-US',
      { ...DEFAULT_SETTINGS, checkProvider: 'languagetool-public' },
      fetchFn,
    );

    expect(res.ok).toBe(true);
    expect(res.issues.filter((i) => i.category === 'spelling')).toHaveLength(0);
  });

  it('supports Google Gemini AI semantic proofreading including synonyms and connection test', async () => {
    const missingKey = await runGeminiCheck({
      model: 'gemini-3.8-flash',
      apiKey: '',
      text: 'Hello world.',
      language: 'en-US',
    });
    expect(missingKey.ok).toBe(false);
    expect(missingKey.error?.code).toBe('not_configured');

    const checkFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    issues: [
                      {
                        category: 'synonym',
                        original: 'fix',
                        replacements: ['refine', 'adjust'],
                        message: 'Consider a more precise verb.',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    );

    const res = await runGeminiCheck({
      model: 'gemini-3.8-flash',
      apiKey: 'AIza-test-key',
      text: 'Please fix the paragraph.',
      language: 'en-US',
      fetchFn: checkFetch,
    });

    expect(res.ok).toBe(true);
    expect(res.providerId).toBe('gemini-check');
    expect(res.issues).toHaveLength(1);
    expect(res.issues[0].category).toBe('synonym');
    expect(res.issues[0].replacements).toEqual(['refine', 'adjust']);

    const connFetch = vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse({ name: 'models/gemini-3.8-flash' }));
    const conn = await testGeminiConnection('gemini-3.8-flash', 'AIza-test-key', connFetch);
    expect(conn.ok).toBe(true);
  });

  it('allows local-ollama on localhost even in Offline-Only Mode and blocks external URLs', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                issues: [
                  {
                    category: 'synonym',
                    original: 'fix',
                    replacements: ['refine'],
                    message: 'Consider a stronger verb.',
                  },
                ],
              }),
            },
          },
        ],
      }),
    );

    const localRes = await dispatchCheckText(
      'Please fix this text.',
      'en-US',
      {
        ...DEFAULT_SETTINGS,
        offlineOnly: true,
        checkProvider: 'local-ollama',
        localOllamaUrl: 'http://localhost:11434/v1',
        localOllamaModel: 'gemma3:1b',
      },
      fetchFn,
    );
    expect(localRes.ok).toBe(true);
    expect(localRes.providerId).toBe('local-ollama');
    expect(localRes.isExternal).toBe(false);
    expect(localRes.issues[0].category).toBe('synonym');

    const externalBlocked = await dispatchCheckText(
      'Please fix this text.',
      'en-US',
      {
        ...DEFAULT_SETTINGS,
        offlineOnly: true,
        checkProvider: 'local-ollama',
        localOllamaUrl: 'https://example.com/v1',
      },
      fetchFn,
    );
    expect(externalBlocked.ok).toBe(false);
    expect(externalBlocked.error?.code).toBe('offline_mode');

    const repaired = parseAiIssuesContent(
      '```json\n{"issues":[{"category":"spelling","original":"macke","replacements":["make"],"message":"Typo."}]\n```',
      'Please macke it nice.',
      { idPrefix: 'ai', ruleId: 'OPENAI_CHECK', ruleDescription: 'Test' },
    );
    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      expect(repaired.issues).toHaveLength(1);
      expect(repaired.issues[0].originalText).toBe('macke');
    }

    const missingBracket = parseAiIssuesContent(
      '```json\n{"issues":[{"category":"style","original":"Please macke it nice.","replacements":["make it nice"]}\n```',
      'Please macke it nice.',
      { idPrefix: 'ai', ruleId: 'OPENAI_CHECK', ruleDescription: 'Test' },
    );
    expect(missingBracket.ok).toBe(true);
    if (missingBracket.ok) {
      expect(missingBracket.issues).toHaveLength(1);
    }
  });

  it('chunks long dictated text with exact offsets, blocks negation flips, and merges deterministic checks', async () => {
    const longText = `${'First dictated sentence about design. '.repeat(25)}\n\nSecond paragraph has a typo.`;
    const chunks = splitTextIntoSemanticChunks(longText, 500);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.text).join('')).toBe(longText);
    for (const c of chunks) {
      expect(longText.slice(c.baseOffset, c.baseOffset + c.text.length)).toBe(c.text);
    }

    const negated = parseAiIssuesContent(
      JSON.stringify({
        issues: [{ category: 'grammar', original: 'dont', replacements: ['do'], message: 'flip' }],
      }),
      'She dont have it.',
      { idPrefix: 'ai', ruleId: 'OPENAI_CHECK', ruleDescription: 'Test' },
    );
    expect(negated.ok).toBe(true);
    if (negated.ok) {
      expect(negated.issues).toHaveLength(0);
    }

    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        choices: [
          {
            message: {
              content: JSON.stringify({
                issues: [
                  { category: 'grammar', original: 'dont', replacements: ['do'], message: 'flip' },
                ],
              }),
            },
          },
        ],
      }),
    );

    const hybrid = await dispatchCheckText(
      'She dont have a apple, and the the proposal , was shared publically befor yestarday.',
      'en-US',
      {
        ...DEFAULT_SETTINGS,
        checkProvider: 'local-ollama',
        localOllamaModel: 'qwen2.5:3b',
      },
      fetchFn,
    );

    expect(hybrid.ok).toBe(true);
    const originals = hybrid.issues.map((i) => i.originalText);
    expect(originals).toContain('dont');
    const dontIssue = hybrid.issues.find((i) => i.originalText === 'dont');
    expect(dontIssue?.replacements[0]).toBe("don't");
    expect(originals).toContain('a');
    expect(originals).toContain('the the');
    expect(originals).toContain(' ,');
    expect(originals).toContain('publically');
    expect(originals).toContain('befor');
    expect(originals).toContain('yestarday');
  });

  it('routes STT automatically to Gemini or OpenAI Whisper when active, otherwise local Whisper', async () => {
    const geminiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        candidates: [{ content: { parts: [{ text: 'Hello from Gemini audio.' }] } }],
      }),
    );

    const geminiRes = await dispatchTranscribeAudio(
      { audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' },
      { ...DEFAULT_SETTINGS, checkProvider: 'gemini-check', geminiCheckApiKey: 'AIza-key' },
      geminiFetch,
    );
    expect(geminiRes.ok).toBe(true);
    expect(geminiRes.text).toBe('Hello from Gemini audio.');
    expect(geminiRes.providerLabel).toContain('Google Gemini');

    const openaiFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(mockJsonResponse({ text: 'Hello from Whisper API.' }));

    const openaiRes = await dispatchTranscribeAudio(
      { audioBase64: 'AAAA', mimeType: 'audio/webm', language: 'en-US' },
      { ...DEFAULT_SETTINGS, checkProvider: 'openai-check', openAiCheckApiKey: 'sk-test' },
      openaiFetch,
    );
    expect(openaiRes.ok).toBe(true);
    expect(openaiRes.text).toBe('Hello from Whisper API.');

    const localMissingSamples = await dispatchTranscribeAudio(
      { language: 'en-US' },
      { ...DEFAULT_SETTINGS, checkProvider: 'languagetool-public' },
    );
    expect(localMissingSamples.ok).toBe(false);
    expect(localMissingSamples.providerLabel).toBe('Local Whisper Large v3 Turbo (On-Device)');
    expect(localMissingSamples.error?.code).toBe('validation_error');
  });

  it('supports Anthropic Claude, Groq, and OpenRouter providers', async () => {
    const claudeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              issues: [
                {
                  category: 'style',
                  original: 'very nice',
                  replacements: ['polished'],
                  message: 'More concise wording.',
                },
              ],
            }),
          },
        ],
      }),
    );

    const claudeRes = await runClaudeCheck({
      model: 'claude-haiku-5-5',
      apiKey: 'sk-ant-test',
      text: 'This is very nice.',
      language: 'en-US',
      fetchFn: claudeFetch,
    });
    expect(claudeRes.ok).toBe(true);
    expect(claudeRes.providerId).toBe('claude-check');
    expect(claudeRes.issues[0].replacements).toEqual(['polished']);
    const claudeBody = JSON.parse(String(claudeFetch.mock.calls[0]?.[1]?.body ?? '{}'));
    expect(claudeBody.temperature).toBeUndefined();

    const claudeConn = await testClaudeConnection(
      'sk-ant-test',
      vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse({ data: [] })),
    );
    expect(claudeConn.ok).toBe(true);

    const groqFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        choices: [{ message: { content: JSON.stringify({ issues: [] }) } }],
      }),
    );
    const groqRes = await dispatchCheckText(
      'Clean sentence.',
      'en-US',
      { ...DEFAULT_SETTINGS, checkProvider: 'groq-check', groqCheckApiKey: 'gsk-test' },
      groqFetch,
    );
    expect(groqRes.ok).toBe(true);
    expect(groqRes.providerId).toBe('groq-check');
    const groqBody = JSON.parse(String(groqFetch.mock.calls[0]?.[1]?.body ?? '{}'));
    expect(groqBody.model).toBe('openai/gpt-oss-20b');
    expect(groqBody.reasoning_effort).toBeUndefined();

    const geminiTrans = await dispatchTranslateText(
      'Hello world.',
      'en',
      'he',
      { ...DEFAULT_SETTINGS, translateProvider: 'gemini-translate', geminiCheckApiKey: 'AIza-key' },
      vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({ candidates: [{ content: { parts: [{ text: 'שלום עולם.' }] } }] }),
      ),
    );
    expect(geminiTrans.ok).toBe(true);
    expect(geminiTrans.translatedText).toBe('שלום עולם.');

    const ollamaTrans = await dispatchTranslateText(
      'Hello world.',
      'auto',
      'es',
      { ...DEFAULT_SETTINGS, offlineOnly: true, translateProvider: 'local-ollama-translate' },
      vi.fn<typeof fetch>().mockResolvedValue(
        mockJsonResponse({ choices: [{ message: { content: 'Hola mundo.' } }] }),
      ),
    );
    expect(ollamaTrans.ok).toBe(true);
    expect(ollamaTrans.translatedText).toBe('Hola mundo.');
  });

  it('validates OpenRouter via /auth/key, rejects empty remote keys, and allows loopback Ollama without key', async () => {
    const emptyRemoteFetch = vi.fn<typeof fetch>();
    const missingKeyRes = await testOpenAIConnection(
      'https://openrouter.ai/api/v1',
      '   ',
      emptyRemoteFetch,
    );
    expect(missingKeyRes.ok).toBe(false);
    expect(missingKeyRes.message).toMatch(/enter an api key/i);
    expect(emptyRemoteFetch).not.toHaveBeenCalled();

    const orFetch = vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse({ data: {} }, 200));
    const orRes = await testOpenAIConnection('https://openrouter.ai/api/v1', 'sk-or-test', orFetch);
    expect(orRes.ok).toBe(true);
    expect(orFetch.mock.calls[0]?.[0]).toBe('https://openrouter.ai/api/v1/auth/key');

    const badOrFetch = vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse({ error: 'Invalid' }, 401));
    const badOrRes = await testOpenAIConnection('https://openrouter.ai/api/v1', 'sk-or-bad', badOrFetch);
    expect(badOrRes.ok).toBe(false);
    expect(badOrRes.message).toContain('401');

    const ollamaFetch = vi.fn<typeof fetch>().mockResolvedValue(mockJsonResponse({ data: [] }, 200));
    const ollamaRes = await testOpenAIConnection('http://localhost:11434/v1', '', ollamaFetch);
    expect(ollamaRes.ok).toBe(true);
    expect(ollamaFetch.mock.calls[0]?.[0]).toBe('http://localhost:11434/v1/models');
  });

  it('does not leak local synonym suggestions onto OpenRouter and blocks AI "very much" synonyms', async () => {
    const cleanOpenRouterFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        choices: [{ message: { content: JSON.stringify({ issues: [] }) } }],
      }),
    );

    const cleanRes = await dispatchCheckText(
      'That is just wonderful. Thank you very much.',
      'en-US',
      {
        ...DEFAULT_SETTINGS,
        checkProvider: 'openrouter-check',
        openRouterCheckApiKey: 'sk-or-test',
        openRouterCheckModel: 'openrouter/free',
      },
      cleanOpenRouterFetch,
    );
    expect(cleanRes.ok).toBe(true);
    expect(cleanRes.issues).toHaveLength(0);

    const parsedAi = parseAiIssuesContent(
      JSON.stringify({
        issues: [
          {
            category: 'synonym',
            original: 'very',
            replacements: ['highly', 'extremely'],
            message: 'Consider a synonym for "very".',
          },
          {
            category: 'synonym',
            original: 'fix',
            replacements: ['resolve'],
            message: 'Use a more formal verb.',
          },
        ],
      }),
      'Thank you very much. We will fix it.',
      { idPrefix: 'or', ruleId: 'OPENROUTER_AI_CHECK', ruleDescription: 'OpenRouter' },
    );
    expect(parsedAi.ok).toBe(true);
    if (parsedAi.ok) {
      expect(parsedAi.issues).toHaveLength(1);
      expect(parsedAi.issues[0].originalText).toBe('fix');
      expect(parsedAi.issues[0].category).toBe('synonym');
    }
  });

  it('ignores Gemini thought parts and surfaces safety blocks instead of corrupting output', async () => {
    const fetchWithThought = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: 'Internal thinking should be excluded.' },
                { text: JSON.stringify({ issues: [] }) },
              ],
            },
          },
        ],
      }),
    );

    const checkRes = await runGeminiCheck({
      model: 'gemini-3.8-flash',
      apiKey: 'AIzaTestKey123456',
      text: 'Sample English text.',
      language: 'en-US',
      fetchFn: fetchWithThought,
    });
    expect(checkRes.ok).toBe(true);
    expect(checkRes.issues).toHaveLength(0);

    const blockedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        promptFeedback: { blockReason: 'SAFETY' },
        candidates: [],
      }),
    );

    const blockedRes = await dispatchTranslateText(
      'היי נארין, עידכנתי את האפליקציה.',
      'he',
      'ne',
      {
        ...DEFAULT_SETTINGS,
        translateProvider: 'gemini-translate',
        geminiCheckApiKey: 'AIzaTestKey123456',
      },
      blockedFetch,
    );
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.error?.message).toContain('SAFETY');
  });

  it('retries echoed Hebrew-to-Nepali translation and fails explicitly if source stays untranslated', async () => {
    const sourceText = 'היי נארין, עדכנתי את האפליקציה שתכלול עוד שפות.';
    const retrySuccessFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [{ content: { parts: [{ text: sourceText }] } }],
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [
            {
              content: {
                parts: [{ text: 'नमस्ते नारिन, मैले एपलाई थप भाषाहरू समेट्ने गरी अपडेट गरेको छु।' }],
              },
            },
          ],
        }),
      );

    const recoveredRes = await dispatchTranslateText(
      sourceText,
      'he',
      'ne',
      {
        ...DEFAULT_SETTINGS,
        translateProvider: 'gemini-translate',
        geminiCheckApiKey: 'AIzaTestKey123456',
      },
      retrySuccessFetch,
    );
    expect(recoveredRes.ok).toBe(true);
    expect(recoveredRes.translatedText).toContain('नमस्ते');
    expect(retrySuccessFetch).toHaveBeenCalledTimes(2);

    const echoForeverFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      mockJsonResponse({
        candidates: [{ content: { parts: [{ text: sourceText }] } }],
      }),
    );

    const failedRes = await dispatchTranslateText(
      sourceText,
      'he',
      'ne',
      {
        ...DEFAULT_SETTINGS,
        translateProvider: 'gemini-translate',
        geminiCheckApiKey: 'AIzaTestKey123456',
      },
      echoForeverFetch,
    );
    expect(failedRes.ok).toBe(false);
    expect(failedRes.error?.code).toBe('malformed_response');
    expect(failedRes.error?.message).toContain('untranslated text');
    expect(echoForeverFetch).toHaveBeenCalledTimes(2);
  });

  it('preserves paragraph separators across multi-chunk translations', async () => {
    const partOne = `${'Sentence one. '.repeat(320)}\n\n`;
    const partTwo = 'Final closing sentence here.';
    const longInput = `${partOne}${partTwo}`;
    expect(splitTextIntoSemanticChunks(longInput, 4000).length).toBeGreaterThanOrEqual(2);

    const chunkedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [{ content: { parts: [{ text: 'पहिलो भाग।' }] } }],
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [{ content: { parts: [{ text: 'अन्तिम वाक्य।' }] } }],
        }),
      );

    const res = await dispatchTranslateText(
      longInput,
      'en',
      'ne',
      {
        ...DEFAULT_SETTINGS,
        translateProvider: 'gemini-translate',
        geminiCheckApiKey: 'AIzaTestKey123456',
      },
      chunkedFetch,
    );
    expect(res.ok).toBe(true);
    expect(res.translatedText).toContain('पहिलो भाग।');
    expect(res.translatedText).toContain('अन्तिम वाक्य।');
    expect(res.translatedText).not.toBe('पहिलो भाग।अन्तिम वाक्य।');
  });

  it('does not leak English local checker issues into Nepali auto-detect Gemini checks', async () => {
    const nepaliWithBrand = 'नमस्ते ग्रामरन App अपडेट भयो';
    const cleanGeminiFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockJsonResponse({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ issues: [] }) }] } }],
      }),
    );

    const res = await dispatchCheckText(
      nepaliWithBrand,
      'auto',
      {
        ...DEFAULT_SETTINGS,
        checkProvider: 'gemini-check',
        geminiCheckApiKey: 'AIzaTestKey123456',
      },
      cleanGeminiFetch,
    );
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
  });
});
