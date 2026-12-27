import { describe, expect, it } from 'vitest';
import {
  applyLiveTranslationResult,
  findLastCompletedSentenceEnd,
  planLiveTranslationStep,
  primeLiveTranslationCache,
} from '../src/shared/liveTranslation';

describe('liveTranslation incremental & sentence-context planner', () => {
  const sig = 'en::he::gemini-translate';

  it('detects true sentence boundaries across scripts while ignoring decimal numbers', () => {
    expect(findLastCompletedSentenceEnd('Version 3.5 is ready')).toBe(0);
    expect(findLastCompletedSentenceEnd('Hello world. Next')).toBe(12);
    expect(findLastCompletedSentenceEnd('מה שלומך? בסדר')).toBe(9);
    expect(findLastCompletedSentenceEnd('नमस्ते। ठीक')).toBe(7);
    expect(findLastCompletedSentenceEnd('你好。谢谢')).toBe(3);
  });

  it('translates only newly added words while preserving already-translated text, then checks full sentence context at sentence end', () => {
    // 1. First phrase
    const p1 = planLiveTranslationStep(null, 'Hello', sig);
    expect(p1.action).toBe('translate');
    if (p1.action !== 'translate') return;
    expect(p1.textToSend).toBe('Hello');
    expect(p1.mode).toBe('sync-tail');
    const r1 = applyLiveTranslationResult(p1, 'שלום');
    expect(r1.fullTranslatedText).toBe('שלום');

    // 2. Trailing space alone causes 0 calls
    const pSpace = planLiveTranslationStep(r1.nextCache, 'Hello ', sig);
    expect(pSpace.action).toBe('noop');

    // 3. Added word sends ONLY "world", NOT "Hello world"
    const p2 = planLiveTranslationStep(r1.nextCache, 'Hello world', sig);
    expect(p2.action).toBe('translate');
    if (p2.action !== 'translate') return;
    expect(p2.textToSend).toBe('world');
    expect(p2.mode).toBe('append-words');
    const r2 = applyLiveTranslationResult(p2, 'עולם');
    expect(r2.fullTranslatedText).toBe('שלום עולם');

    // 4. Deleting trailing word back to "Hello" restores checkpoint with 0 API calls
    const pRestore = planLiveTranslationStep(r2.nextCache, 'Hello', sig);
    expect(pRestore.action).toBe('restore');
    if (pRestore.action !== 'restore') return;
    expect(pRestore.translatedText).toBe('שלום');

    // 5. Completing sentence with "." checks full sentence context & locks it
    const p3 = planLiveTranslationStep(r2.nextCache, 'Hello world.', sig);
    expect(p3.action).toBe('translate');
    if (p3.action !== 'translate') return;
    expect(p3.textToSend).toBe('Hello world.');
    expect(p3.mode).toBe('finalize-sentence');
    expect(p3.debounceMs).toBeLessThan(450);
    const r3 = applyLiveTranslationResult(p3, 'שלום עולם!');
    expect(r3.fullTranslatedText).toBe('שלום עולם!');

    // 6. Adding second sentence sends ONLY new words ("How"), never sentence 1 ("Hello world.")
    const p4 = planLiveTranslationStep(r3.nextCache, 'Hello world. How', sig);
    expect(p4.action).toBe('translate');
    if (p4.action !== 'translate') return;
    expect(p4.textToSend).toBe('How');
    const r4 = applyLiveTranslationResult(p4, 'מה');
    expect(r4.fullTranslatedText).toBe('שלום עולם! מה');

    // 7. Appending " are you" sends only added words ("are you")
    const p5 = planLiveTranslationStep(r4.nextCache, 'Hello world. How are you', sig);
    expect(p5.action).toBe('translate');
    if (p5.action !== 'translate') return;
    expect(p5.textToSend).toBe('are you');
    expect(p5.mode).toBe('append-words');
    const r5 = applyLiveTranslationResult(p5, 'שלומך');
    expect(r5.fullTranslatedText).toBe('שלום עולם! מה שלומך');

    // 8. Finishing second sentence checks context ONLY for sentence 2 ("How are you?")
    const p6 = planLiveTranslationStep(r5.nextCache, 'Hello world. How are you?', sig);
    expect(p6.action).toBe('translate');
    if (p6.action !== 'translate') return;
    expect(p6.textToSend).toBe('How are you?');
    expect(p6.mode).toBe('finalize-sentence');
    const r6 = applyLiveTranslationResult(p6, 'מה נשמע?');
    expect(r6.fullTranslatedText).toBe('שלום עולם! מה נשמע?');
  });

  it('uses idle debounce instead of immediate re-send during character deletion, and invalidates cleanly on language change', () => {
    const cache = primeLiveTranslationCache('Good morning', 'בוקר טוב', sig);
    const pDel = planLiveTranslationStep(cache, 'Good morni', sig);
    expect(pDel.action).toBe('translate');
    if (pDel.action === 'translate') {
      expect(pDel.debounceMs).toBeGreaterThanOrEqual(1500);
    }

    const pNewPair = planLiveTranslationStep(cache, 'Good morning', 'en::es::gemini-translate');
    expect(pNewPair.action).toBe('translate');
    if (pNewPair.action === 'translate') {
      expect(pNewPair.textToSend).toBe('Good morning');
    }
  });

  it('keeps surrounding completed sentences untouched during middle edits and pre-punctuation backspace', () => {
    const multiCache = primeLiveTranslationCache(
      'First sentence. Second sentence. Third sentence.',
      'משפט ראשון. משפט שני. משפט שלישי.',
      sig,
    );
    expect(multiCache.approvedChunks).toHaveLength(3);

    // Edit ONLY the middle sentence -> prefix "First sentence." and suffix " Third sentence." stay intact!
    const pMid = planLiveTranslationStep(
      multiCache,
      'First sentence. Edited second. Third sentence.',
      sig,
    );
    expect(pMid.action).toBe('translate');
    if (pMid.action !== 'translate') return;
    expect(pMid.mode).toBe('edit-middle');
    expect(pMid.textToSend).toBe('Edited second.');
    const rMid = applyLiveTranslationResult(pMid, 'שני ערוך.');
    expect(rMid.fullTranslatedText).toBe('משפט ראשון. שני ערוך. משפט שלישי.');

    // Removing trailing "." after finalizing restores pre-punctuation draft with 0 API calls
    const pDraft = planLiveTranslationStep(null, 'Hello world', sig);
    if (pDraft.action !== 'translate') return;
    const rDraft = applyLiveTranslationResult(pDraft, 'שלום עולם');
    const pFin = planLiveTranslationStep(rDraft.nextCache, 'Hello world.', sig);
    if (pFin.action !== 'translate') return;
    const rFin = applyLiveTranslationResult(pFin, 'שלום עולם!');

    const pUndoDot = planLiveTranslationStep(rFin.nextCache, 'Hello world', sig);
    expect(pUndoDot.action).toBe('restore');
    if (pUndoDot.action === 'restore') {
      expect(pUndoDot.translatedText).toBe('שלום עולם');
    }
  });
});
