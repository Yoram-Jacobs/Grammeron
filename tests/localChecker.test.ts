import { describe, expect, it } from 'vitest';
import { runLocalBasicCheck } from '../src/shared/localChecker';
import { applyAllOpenReplacements } from '../src/shared/textEngine';

describe('runLocalBasicCheck', () => {
  it('detects spelling, grammar, punctuation, and style issues offline', () => {
    const sample =
      'She dont have a apple for the the meeting , and i recieved alot of help in order to finish.';
    const result = runLocalBasicCheck(sample, 'en-US');

    expect(result.ok).toBe(true);
    expect(result.isExternal).toBe(false);
    expect(result.issues.length).toBeGreaterThanOrEqual(7);

    const rules = new Set(result.issues.map((i) => i.ruleId));
    expect(rules.has('LOCAL_SPELLING_DONT')).toBe(true);
    expect(rules.has('LOCAL_ARTICLE_AN')).toBe(true);
    expect(rules.has('LOCAL_REPEATED_WORD')).toBe(true);
    expect(rules.has('LOCAL_SPACE_BEFORE_PUNCT')).toBe(true);
    expect(rules.has('LOCAL_UPPERCASE_I')).toBe(true);
    expect(rules.has('LOCAL_SPELLING_RECIEVED')).toBe(true);
    expect(rules.has('LOCAL_SPELLING_ALOT')).toBe(true);
    expect(rules.has('LOCAL_WORDY_PHRASE')).toBe(true);

    const applied = applyAllOpenReplacements(sample, result.issues);
    expect(applied.nextText).toBe(
      "She don't have an apple for the meeting, and I received a lot of help to finish.",
    );
  });

  it('handles silent-h and consonant-sound u exceptions for a/an', () => {
    const okText = 'An hour at a university is a useful start.';
    const res = runLocalBasicCheck(okText, 'en-US');
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);
  });

  it('returns empty_text error on whitespace input', () => {
    const res = runLocalBasicCheck('   ', 'en-US');
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('empty_text');
  });

  it('rejects unsupported non-English/non-Hebrew languages cleanly', () => {
    const res = runLocalBasicCheck('Bonjour tout le monde.', 'fr');
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe('unsupported_language');
  });

  it('catches fuzzy English typos, possessive wording, and missing punctuation', () => {
    const sample =
      'The navy jeans have a degratet washed pattern on the front view. This pattern should appear on the rear view as well (since patterns, material, and colors are the garment basic attributes) Ple refin th garment appearing from the back';
    const res = runLocalBasicCheck(sample, 'en-US');
    expect(res.ok).toBe(true);
    expect(res.issues.length).toBeGreaterThanOrEqual(6);

    const applied = applyAllOpenReplacements(sample, res.issues);
    expect(applied.nextText).toBe(
      "The navy jeans have a degraded washed pattern on the front view. This pattern should appear on the rear view as well (since patterns, material, and colors are the garment's basic attributes). Please refine the garment appearing from the back.",
    );
  });

  it('supports Hebrew spelling, grammar, and punctuation checks', () => {
    const sample = 'ניראה לי של של בגלל שזה לאומת הדוגמה הקודמת';
    const res = runLocalBasicCheck(sample, 'he-IL');
    expect(res.ok).toBe(true);
    expect(res.detectedLanguage?.code).toBe('he-IL');
    expect(res.issues.length).toBeGreaterThanOrEqual(4);

    const autoRes = runLocalBasicCheck('אפשר ליראות את זה ביגלל הטעות', 'auto');
    expect(autoRes.ok).toBe(true);
    expect(autoRes.detectedLanguage?.code).toBe('he-IL');
    expect(autoRes.issues.length).toBeGreaterThanOrEqual(2);
  });

  it('catches phonetic typos like "For th sicx dey wa dant hav eni"', () => {
    const res = runLocalBasicCheck('For th sicx dey wa dant hav eni', 'en');
    expect(res.ok).toBe(true);
    expect(res.issues.length).toBeGreaterThanOrEqual(6);
  });

  it('does not falsely flag valid words like "male" as spelling errors and suggests synonyms', () => {
    const sample =
      'The male avatar looks like he has a hump or sclerosis. Please fix the male avatar so it looks natural.';
    const res = runLocalBasicCheck(sample, 'en-US');
    expect(res.ok).toBe(true);
    const spellingIssues = res.issues.filter((i) => i.category === 'spelling');
    expect(spellingIssues).toHaveLength(0);

    const synonymIssues = res.issues.filter((i) => i.category === 'synonym');
    expect(synonymIssues.some((i) => i.originalText === 'fix')).toBe(true);
    expect(synonymIssues.some((i) => i.originalText === 'male')).toBe(true);
  });

  it('catches lowercase sentence starts on new lines and missing periods at line ends', () => {
    const sample =
      'he dont have a apple for the meeting.\nEach manager is reviewing the draft today\nfirst time i saw you was yesterday';
    const res = runLocalBasicCheck(sample, 'en-US');
    expect(res.ok).toBe(true);

    const capIssues = res.issues.filter((i) => i.ruleId === 'LOCAL_SENTENCE_CAPITALIZATION');
    expect(capIssues.map((i) => i.originalText)).toEqual(['h', 'f']);

    const endPeriods = res.issues.filter((i) => i.ruleId === 'LOCAL_END_PERIOD');
    expect(endPeriods.map((i) => i.originalText)).toEqual(['today', 'yesterday']);
  });

  it('does not flag "very" or fixed collocations like "Thank you very much." with unnatural synonyms', () => {
    const politeText = 'That is just wonderful. Thank you very much.';
    const res = runLocalBasicCheck(politeText, 'en-US');
    expect(res.ok).toBe(true);
    expect(res.issues).toHaveLength(0);

    const repeatedVery = runLocalBasicCheck('She is very tired, and he looks very calm.', 'en-US');
    expect(repeatedVery.ok).toBe(true);
    expect(repeatedVery.issues.filter((i) => i.category === 'synonym')).toHaveLength(1);
  });

  it('skips English deterministic rules for Nepali and non-English scripts in auto-detect mode', () => {
    const nepaliMixed = runLocalBasicCheck('नमस्ते नारिन app update लिंक भोलि हेर्नुहोस्', 'auto');
    expect(nepaliMixed.ok).toBe(true);
    expect(nepaliMixed.issues).toHaveLength(0);

    const vietnameseText = runLocalBasicCheck('xin chào bạn ứng dụng đã cập nhật hôm nay', 'auto');
    expect(vietnameseText.ok).toBe(true);
    expect(vietnameseText.issues).toHaveLength(0);

    const explicitNepali = runLocalBasicCheck('hello world missing period here', 'ne-NP');
    expect(explicitNepali.ok).toBe(false);
    expect(explicitNepali.error?.code).toBe('unsupported_language');
  });
});
