import { describe, expect, it } from 'vitest';
import {
  applyAllOpenReplacements,
  applyIssueReplacement,
  buildAnnotatedSegments,
  computeTextStats,
  dismissIssue,
  markIssuesStaleOnManualEdit,
} from '../src/shared/textEngine';
import type { CheckIssue } from '../src/shared/types';

function makeIssue(
  id: string,
  offset: number,
  originalText: string,
  replacements: string[],
  category: CheckIssue['category'] = 'spelling',
): CheckIssue {
  return {
    id,
    category,
    ruleId: 'TEST_RULE',
    ruleDescription: 'Test rule',
    message: 'Test message',
    offset,
    length: originalText.length,
    originalText,
    replacements,
    status: 'open',
  };
}

describe('textEngine', () => {
  it('computes accurate word, character, and sentence stats', () => {
    expect(computeTextStats('')).toEqual({
      words: 0,
      characters: 0,
      charactersNoSpaces: 0,
      sentences: 0,
      readingTimeMinutes: 0,
    });

    const stats = computeTextStats('Hello world. How are you today?');
    expect(stats.words).toBe(6);
    expect(stats.characters).toBe(31);
    expect(stats.charactersNoSpaces).toBe(26);
    expect(stats.sentences).toBe(2);
    expect(stats.readingTimeMinutes).toBe(1);
  });

  it('applies a replacement and shifts downstream issue offsets accurately', () => {
    const text = 'Teh cat saw alot of mice.';
    const i1 = makeIssue('i1', 0, 'Teh', ['The']);
    const i2 = makeIssue('i2', 12, 'alot', ['a lot']);

    const res = applyIssueReplacement(text, [i1, i2], 'i1', 'The');
    expect(res.applied).toBe(true);
    expect(res.nextText).toBe('The cat saw alot of mice.');

    const updatedI2 = res.nextIssues.find((item) => item.id === 'i2')!;
    expect(updatedI2.offset).toBe(12);
    expect(res.nextText.slice(updatedI2.offset, updatedI2.offset + updatedI2.length)).toBe('alot');

    // Now replace 'alot' (len 4) -> 'a lot' (len 5), shifting anything after by +1
    const res2 = applyIssueReplacement(res.nextText, res.nextIssues, 'i2', 'a lot');
    expect(res2.applied).toBe(true);
    expect(res2.nextText).toBe('The cat saw a lot of mice.');
  });

  it('marks overlapping issues stale when a replacement covers them', () => {
    const text = 'in order to go';
    const i1 = makeIssue('i1', 0, 'in order to', ['to'], 'style');
    const i2 = makeIssue('i2', 3, 'order', ['sequence'], 'spelling');

    const res = applyIssueReplacement(text, [i1, i2], 'i1', 'to');
    expect(res.applied).toBe(true);
    expect(res.nextText).toBe('to go');
    expect(res.nextIssues.find((item) => item.id === 'i2')?.status).toBe('stale');
  });

  it('applies all open suggestions with varying replacement lengths cleanly', () => {
    const text = 'Teh team recieved alot of feedback , yesterady.';
    const issues = [
      makeIssue('i1', text.indexOf('Teh'), 'Teh', ['The']),
      makeIssue('i2', text.indexOf('recieved'), 'recieved', ['received']),
      makeIssue('i3', text.indexOf('alot'), 'alot', ['a lot']),
      makeIssue('i4', text.indexOf(' ,'), ' ,', [','], 'punctuation'),
      makeIssue('i5', text.indexOf('yesterady'), 'yesterady', ['yesterday']),
    ];

    const res = applyAllOpenReplacements(text, issues);
    expect(res.appliedCount).toBe(5);
    expect(res.nextText).toBe('The team received a lot of feedback, yesterday.');
    expect(res.nextIssues.every((i) => i.status === 'accepted')).toBe(true);
  });

  it('dismisses an issue without altering text', () => {
    const i1 = makeIssue('i1', 0, 'Teh', ['The']);
    const next = dismissIssue([i1], 'i1');
    expect(next[0].status).toBe('dismissed');
  });

  it('shifts downstream issues and marks edited region stale on manual edits', () => {
    const prev = 'Hello teh world.';
    const next = 'Hello there, teh world.';
    const i1 = makeIssue('i1', 6, 'teh', ['the']);

    const updated = markIssuesStaleOnManualEdit(prev, next, [i1]);
    expect(updated[0].status).toBe('open');
    expect(updated[0].offset).toBe(13);
    expect(next.slice(updated[0].offset, updated[0].offset + updated[0].length)).toBe('teh');

    const editedInside = markIssuesStaleOnManualEdit(prev, 'Hello txeh world.', [i1]);
    expect(editedInside[0].status).toBe('stale');
  });

  it('reconstructs exact text in buildAnnotatedSegments even with overlapping issues', () => {
    const text = 'in order to test';
    const i1 = makeIssue('i1', 0, 'in order to', ['to'], 'style');
    const i2 = makeIssue('i2', 3, 'order', ['sequence'], 'spelling');
    const segments = buildAnnotatedSegments(text, [i1, i2], 'i1');
    expect(segments.map((s) => s.text).join('')).toBe(text);
    expect(segments[0].kind).toBe('issue');
    expect(segments[0].isSelected).toBe(true);
  });
});
