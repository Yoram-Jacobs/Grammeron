import { describe, expect, it } from 'vitest';
import {
  applyLiveCheckResult,
  planLiveCheckStep,
  primeLiveCheckCache,
} from '../src/shared/liveCheck';
import type { CheckIssue } from '../src/shared/types';

function makeIssue(offset: number, originalText: string, id = `iss-${offset}`): CheckIssue {
  return {
    id,
    category: 'spelling',
    ruleId: 'TEST',
    ruleDescription: 'Test rule',
    message: 'Fix typo.',
    offset,
    length: originalText.length,
    originalText,
    replacements: ['fixed'],
    status: 'open',
  };
}

describe('liveCheck incremental sentence planner', () => {
  const sig = 'gemini-check::en-US';

  it('checks only newly typed sentences without re-sending completed sentences, and isolates middle edits', () => {
    const p1 = planLiveCheckStep(null, 'First teh sentence.', sig);
    expect(p1.action).toBe('check');
    if (p1.action !== 'check') return;
    expect(p1.textToSend).toBe('First teh sentence.');
    expect(p1.sliceBaseOffset).toBe(0);

    const r1 = applyLiveCheckResult(p1, [makeIssue(6, 'teh')]);
    expect(r1.nextCache.checkedSentences).toHaveLength(1);
    expect(r1.issues[0].offset).toBe(6);

    // Adding a second sentence sends ONLY "Second wrd sentence." and shifts its issue offset cleanly
    const full2 = 'First teh sentence. Second wrd sentence.';
    const p2 = planLiveCheckStep(r1.nextCache, full2, sig);
    expect(p2.action).toBe('check');
    if (p2.action !== 'check') return;
    expect(p2.textToSend).toBe('Second wrd sentence.');
    expect(p2.sliceBaseOffset).toBe(20);

    const r2 = applyLiveCheckResult(p2, [makeIssue(7, 'wrd')]);
    expect(r2.nextCache.checkedSentences).toHaveLength(2);
    expect(r2.issues.map((i) => ({ text: full2.slice(i.offset, i.offset + i.length), offset: i.offset }))).toEqual([
      { text: 'teh', offset: 6 },
      { text: 'wrd', offset: 27 },
    ]);

    // Add third sentence -> first two locked
    const full3 = 'First teh sentence. Second wrd sentence. Third ok.';
    const p3 = planLiveCheckStep(r2.nextCache, full3, sig);
    if (p3.action !== 'check') return;
    expect(p3.textToSend).toBe('Third ok.');
    const r3 = applyLiveCheckResult(p3, []);
    expect(r3.nextCache.checkedSentences).toHaveLength(3);

    // Edit ONLY middle sentence -> sends ONLY sentence 2, keeps sentence 1 & 3 cached!
    const editedFull = 'First teh sentence. Updated line. Third ok.';
    const pMid = planLiveCheckStep(r3.nextCache, editedFull, sig);
    expect(pMid.action).toBe('check');
    if (pMid.action !== 'check') return;
    expect(pMid.textToSend).toBe('Updated line.');
    expect(pMid.keptPrefix).toHaveLength(1);
    expect(pMid.keptSuffix).toHaveLength(1);
  });

  it('waits past mid-word characters and deletions, and restores boundary deletions with 0 API calls', () => {
    const cache = primeLiveCheckCache('First sentence.', [makeIssue(0, 'First')], sig);

    // Partial typing after completed sentence gets >1s debounce instead of firing per character
    const pMidWord = planLiveCheckStep(cache, 'First sentence. Hel', sig);
    expect(pMidWord.action).toBe('check');
    if (pMidWord.action === 'check') {
      expect(pMidWord.textToSend).toBe('Hel');
      expect(pMidWord.debounceMs).toBeGreaterThanOrEqual(1100);
    }

    // Deleting back to "First sentence." restores immediately with 0 API calls
    const pRestore = planLiveCheckStep(cache, 'First sentence.', sig);
    expect(pRestore.action).toBe('noop');

    const withTail = applyLiveCheckResult(pMidWord as Extract<typeof pMidWord, { action: 'check' }>, []);
    const pBack = planLiveCheckStep(withTail.nextCache, 'First sentence.', sig);
    expect(pBack.action).toBe('restore');
    if (pBack.action === 'restore') {
      expect(pBack.issues).toHaveLength(1);
    }
  });
});
