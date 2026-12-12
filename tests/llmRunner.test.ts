import { describe, expect, it } from 'vitest';
import { runLlmProofread, runLlmTranslate } from '../electron/providers/llmRunner';

describe('llmRunner', () => {
  it('maps HTTP 401 and 429 failures uniformly in runLlmProofread', async () => {
    const authRes = await runLlmProofread({
      providerId: 'openai-check',
      providerLabel: 'Test Provider',
      isExternal: true,
      text: 'This is a test sentence.',
      language: 'en-US',
      maxChunkChars: 2000,
      timeoutMs: 5000,
      idPrefix: 'test',
      ruleId: 'TEST_RULE',
      ruleDescription: 'Test description',
      transport: async () => ({ ok: false, kind: 'http', status: 401, rawMessage: 'Unauthorized' }),
    });
    expect(authRes.ok).toBe(false);
    expect(authRes.error?.code).toBe('auth_error');

    const rateRes = await runLlmProofread({
      providerId: 'gemini-check',
      providerLabel: 'Test Gemini',
      isExternal: true,
      text: 'This is a test sentence.',
      language: 'en-US',
      maxChunkChars: 2000,
      timeoutMs: 5000,
      idPrefix: 'test',
      ruleId: 'TEST_RULE',
      ruleDescription: 'Test description',
      transport: async () => ({ ok: false, kind: 'http', status: 429, rawMessage: 'Rate limit' }),
    });
    expect(rateRes.ok).toBe(false);
    expect(rateRes.error?.code).toBe('rate_limited');
  });

  it('returns partial issues with a warning when a later chunk fails', async () => {
    let callCount = 0;
    const text = `${'First paragraph with a typo teh here.\n\n'.repeat(3)}Second paragraph.`;
    const res = await runLlmProofread({
      providerId: 'openai-check',
      providerLabel: 'Test Provider',
      isExternal: true,
      text,
      language: 'en-US',
      maxChunkChars: 60,
      timeoutMs: 5000,
      idPrefix: 'test',
      ruleId: 'TEST_RULE',
      ruleDescription: 'Test description',
      transport: async () => {
        callCount += 1;
        if (callCount === 1) {
          return {
            ok: true,
            text: JSON.stringify({
              issues: [
                {
                  category: 'spelling',
                  original: 'teh',
                  replacements: ['the'],
                  message: 'Spelling typo.',
                },
              ],
            }),
          };
        }
        return { ok: false, kind: 'network', error: new Error('timeout') };
      },
    });

    expect(res.ok).toBe(true);
    expect(res.issues.length).toBeGreaterThan(0);
    expect(res.warnings?.[0]).toContain('partial AI results');
  });

  it('translates multi-chunk text and rejects empty translations', async () => {
    const res = await runLlmTranslate({
      providerId: 'openai-translate',
      providerLabel: 'Test Translator',
      isExternal: true,
      text: 'Hello world.\n\nSecond paragraph.',
      sourceLang: 'en',
      targetLang: 'es',
      maxChunkChars: 20,
      timeoutMs: 5000,
      transport: async ({ userPrompt }) => ({
        ok: true,
        text: userPrompt.includes('Hello') ? 'Hola mundo. ' : 'Segundo párrafo.',
      }),
    });

    expect(res.ok).toBe(true);
    expect(res.translatedText).toBe('Hola mundo.\n\nSegundo párrafo.');

    const emptyRes = await runLlmTranslate({
      providerId: 'openai-translate',
      providerLabel: 'Test Translator',
      isExternal: true,
      text: 'Hello world.',
      sourceLang: 'en',
      targetLang: 'es',
      maxChunkChars: 2000,
      timeoutMs: 5000,
      transport: async () => ({ ok: true, text: '   ' }),
    });

    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.error?.code).toBe('malformed_response');
  });
});
