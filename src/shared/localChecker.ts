import {
  FUZZY_SHORTCUTS,
  isAlwaysSynonymCandidate,
  isKnownEnglishWord,
  suggestEnglishSpelling,
  suggestSynonyms,
} from './englishDictionary';
import { isCheckLanguageSupported } from './languages';
import type { CheckIssue, CheckTextResponse, IssueCategory } from './types';

const HEBREW_TYPOS: Record<string, { replacement: string; message: string }> = {
  לאומת: { replacement: 'לעומת', message: 'כתיב תקני: "לעומת" (בע\' ולא בא\').' },
  ביגלל: { replacement: 'בגלל', message: 'כתיב חסר ניקוד: "בגלל" ללא י\'.' },
  ליראות: { replacement: 'לראות', message: 'כתיב תקני: "לראות" ללא י\'.' },
  ליכתוב: { replacement: 'לכתוב', message: 'כתיב תקני: "לכתוב" ללא י\'.' },
  ליקרוא: { replacement: 'לקרוא', message: 'כתיב תקני: "לקרוא" ללא י\'.' },
  ליהיות: { replacement: 'להיות', message: 'כתיב תקני: "להיות" ללא י\' הראשונה.' },
  ניראה: { replacement: 'נראה', message: 'כתיב תקני: "נראה" ללא י\'.' },
  מיתחת: { replacement: 'מתחת', message: 'כתיב תקני: "מתחת" ללא י\'.' },
  היזדמנות: { replacement: 'הזדמנות', message: 'כתיב תקני: "הזדמנות" ללא י\'.' },
  מישפט: { replacement: 'משפט', message: 'כתיב תקני: "משפט" ללא י\'.' },
  ליכנס: { replacement: 'להיכנס', message: 'כתיב תקני: "להיכנס".' },
  איפשר: { replacement: 'אפשר', message: 'כתיב תקני: "אפשר" ללא י\'.' },
  אוליבמקום: { replacement: 'אולי במקום', message: 'רווח חסר בין המילים.' },
};

const HEBREW_GRAMMAR_RULES: Array<{
  pattern: RegExp;
  replacement: string;
  category: IssueCategory;
  ruleId: string;
  message: string;
}> = [
  {
    pattern: /\bבגלל\s+ש(?=[\u0590-\u05FF])/g,
    replacement: 'משום ש',
    category: 'grammar',
    ruleId: 'HE_BIGLAL_SHE',
    message: 'בעברית תקנית עדיף "משום ש-" או "מפני ש-" במקום "בגלל ש-".',
  },
  {
    pattern: /\bלמרות\s+ש(?=[\u0590-\u05FF])/g,
    replacement: 'אף ש',
    category: 'style',
    ruleId: 'HE_LAMROT_SHE',
    message: 'לניסוח תקני יותר מומלץ "אף ש-" או "אף על פי ש-" במקום "למרות ש-".',
  },
  {
    pattern: /\bבמידה\s+ו(?=[\u0590-\u05FF])/g,
    replacement: 'אם',
    category: 'grammar',
    ruleId: 'HE_BEMIDA_VE',
    message: 'במשפט תנאי עדיף להשתמש במילת התנאי "אם" במקום "במידה ו-".',
  },
];

const MISSPELLINGS: Record<string, { replacement: string; message: string }> = {
  teh: { replacement: 'the', message: 'Possible typo: "teh" is usually spelled "the".' },
  recieve: { replacement: 'receive', message: 'Spelling: "i" before "e" except after "c" ("receive").' },
  recieved: { replacement: 'received', message: 'Spelling: "received" is spelled with "ei".' },
  seperate: { replacement: 'separate', message: 'Spelling: "separate" is spelled with "a" in the middle.' },
  definately: { replacement: 'definitely', message: 'Spelling: "definitely" comes from "finite".' },
  occured: { replacement: 'occurred', message: 'Spelling: "occurred" has a double "r".' },
  accomodate: { replacement: 'accommodate', message: 'Spelling: "accommodate" has two "c"s and two "m"s.' },
  adress: { replacement: 'address', message: 'Spelling: "address" has two "d"s.' },
  alot: { replacement: 'a lot', message: '"A lot" is written as two separate words.' },
  untill: { replacement: 'until', message: 'Spelling: "until" ends with a single "l".' },
  wich: { replacement: 'which', message: 'Spelling: "which" starts with "wh".' },
  thier: { replacement: 'their', message: 'Spelling: "their" is spelled "ei".' },
  becuase: { replacement: 'because', message: 'Spelling error: "because".' },
  beacuse: { replacement: 'because', message: 'Spelling error: "because".' },
  yesterady: { replacement: 'yesterday', message: 'Spelling error: "yesterday".' },
  tommorow: { replacement: 'tomorrow', message: 'Spelling: "tomorrow" has one "m" and two "r"s.' },
  publically: { replacement: 'publicly', message: 'Usage/spelling: "publicly" is the standard spelling.' },
  neccessary: { replacement: 'necessary', message: 'Spelling: "necessary" has one "c" and two "s"s.' },
  enviroment: { replacement: 'environment', message: 'Spelling: "environment" includes an "n" before "ment".' },
  goverment: { replacement: 'government', message: 'Spelling: "government" includes an "n" before "ment".' },
  langauge: { replacement: 'language', message: 'Spelling error: "language".' },
  grammer: { replacement: 'grammar', message: 'Spelling: "grammar" ends with "-ar".' },
  translater: { replacement: 'translator', message: 'Spelling: "translator" ends with "-or".' },
  pronounciation: { replacement: 'pronunciation', message: 'Spelling: "pronunciation" drops the second "o".' },
  calender: { replacement: 'calendar', message: 'Spelling: "calendar" ends with "-ar".' },
  independant: { replacement: 'independent', message: 'Spelling: "independent" ends with "-ent".' },
  maintainance: { replacement: 'maintenance', message: 'Spelling: "maintenance" uses "ten".' },
  refered: { replacement: 'referred', message: 'Spelling: "referred" has two "r"s.' },
  truely: { replacement: 'truly', message: 'Spelling: "truly" drops the "e".' },
  wierd: { replacement: 'weird', message: 'Spelling: "weird" uses "ei".' },
  freind: { replacement: 'friend', message: 'Spelling: "friend" uses "ie".' },
  persue: { replacement: 'pursue', message: 'Spelling: "pursue" begins with "pur-".' },
  sucess: { replacement: 'success', message: 'Spelling: "success" has two "c"s and two "s"s.' },
  sucessful: { replacement: 'successful', message: 'Spelling: "successful" has two "c"s and two "s"s.' },
  dont: { replacement: "don't", message: 'Missing apostrophe in contraction "don\'t".' },
  cant: { replacement: "can't", message: 'Missing apostrophe if you meant the contraction "can\'t".' },
  wont: { replacement: "won't", message: 'Missing apostrophe if you meant the contraction "won\'t".' },
  didnt: { replacement: "didn't", message: 'Missing apostrophe in contraction "didn\'t".' },
  doesnt: { replacement: "doesn't", message: 'Missing apostrophe in contraction "doesn\'t".' },
  isnt: { replacement: "isn't", message: 'Missing apostrophe in contraction "isn\'t".' },
  arent: { replacement: "aren't", message: 'Missing apostrophe in contraction "aren\'t".' },
  wasnt: { replacement: "wasn't", message: 'Missing apostrophe in contraction "wasn\'t".' },
  werent: { replacement: "weren't", message: 'Missing apostrophe in contraction "weren\'t".' },
  shouldnt: { replacement: "shouldn't", message: 'Missing apostrophe in contraction "shouldn\'t".' },
  couldnt: { replacement: "couldn't", message: 'Missing apostrophe in contraction "couldn\'t".' },
  wouldnt: { replacement: "wouldn't", message: 'Missing apostrophe in contraction "wouldn\'t".' },
  havent: { replacement: "haven't", message: 'Missing apostrophe in contraction "haven\'t".' },
  hasnt: { replacement: "hasn't", message: 'Missing apostrophe in contraction "hasn\'t".' },
  hadnt: { replacement: "hadn't", message: 'Missing apostrophe in contraction "hadn\'t".' },
};

const WORDY_PHRASES: Array<{ pattern: RegExp; replacement: string; message: string }> = [
  {
    pattern: /\bin order to\b/gi,
    replacement: 'to',
    message: 'Style: "in order to" can often be shortened to "to" for clarity.',
  },
  {
    pattern: /\bdue to the fact that\b/gi,
    replacement: 'because',
    message: 'Style: "due to the fact that" is wordy; consider "because".',
  },
  {
    pattern: /\bat this point in time\b/gi,
    replacement: 'now',
    message: 'Style: "at this point in time" can be simplified to "now".',
  },
  {
    pattern: /\bfor the purpose of\b/gi,
    replacement: 'for',
    message: 'Style: "for the purpose of" can often be shortened to "for".',
  },
];

const SILENT_H_PREFIXES = ['hour', 'honest', 'honor', 'honour', 'heir', 'herb'];
const CONSONANT_SOUND_VOWEL_PREFIXES = [
  'uni',
  'use',
  'usu',
  'eur',
  'one',
  'once',
  'ubi',
  'uke',
  'ufo',
  'utensil',
  'util',
];

function matchCase(source: string, target: string): string {
  if (!source) return target;
  if (source === source.toUpperCase() && source.length > 1) {
    return target.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function expectsAn(nextWordRaw: string): boolean {
  const word = nextWordRaw.toLowerCase();
  if (!word) return false;
  if (SILENT_H_PREFIXES.some((prefix) => word.startsWith(prefix))) {
    return true;
  }
  if (CONSONANT_SOUND_VOWEL_PREFIXES.some((prefix) => word.startsWith(prefix))) {
    return false;
  }
  return /^[aeiou]/.test(word);
}

const PROTECTED_SYNONYM_COLLOCATIONS: Record<string, string[]> = {
  very: [
    'very much',
    'very well',
    'thank you very much',
    'the very',
    'not very',
    'so very',
    'very own',
    'very first',
    'very last',
    'very same',
    'very best',
  ],
  really: ['really well', 'not really'],
  good: [
    'good morning',
    'good afternoon',
    'good evening',
    'good night',
    'good luck',
    'good job',
    'good idea',
    'as good as',
  ],
  bad: ['too bad', 'not bad', 'my bad'],
  big: ['big deal', 'no big deal'],
  make: ['make sure', 'make sense'],
};

function isProtectedSynonymCollocation(text: string, offset: number, word: string): boolean {
  const lower = word.toLowerCase();
  const phrases = PROTECTED_SYNONYM_COLLOCATIONS[lower];
  if (!phrases) return false;

  const windowStart = Math.max(0, offset - 32);
  const windowEnd = Math.min(text.length, offset + word.length + 32);
  const localWindow = text.slice(windowStart, windowEnd).toLowerCase();
  const relStart = offset - windowStart;
  const relEnd = relStart + word.length;

  for (const phrase of phrases) {
    let searchFrom = 0;
    while (searchFrom < localWindow.length) {
      const idx = localWindow.indexOf(phrase, searchFrom);
      if (idx === -1) break;
      const beforeChar = idx === 0 ? ' ' : localWindow[idx - 1];
      const afterChar =
        idx + phrase.length >= localWindow.length ? ' ' : localWindow[idx + phrase.length];
      if (!/[a-z0-9]/.test(beforeChar) && !/[a-z0-9]/.test(afterChar)) {
        if (relStart >= idx && relEnd <= idx + phrase.length) {
          return true;
        }
      }
      searchFrom = idx + 1;
    }
  }
  return false;
}

export function runLocalBasicCheck(text: string, language: string): CheckTextResponse {
  if (!text.trim()) {
    return {
      ok: false,
      providerId: 'local-basic',
      providerLabel: 'Built-in Local Basic Checker (Offline)',
      isExternal: false,
      issues: [],
      error: {
        code: 'empty_text',
        message: 'Enter or paste some text before checking.',
      },
    };
  }

  const langCheck = isCheckLanguageSupported('local-basic', language);
  if (!langCheck.supported) {
    return {
      ok: false,
      providerId: 'local-basic',
      providerLabel: 'Built-in Local Basic Checker (Offline)',
      isExternal: false,
      issues: [],
      error: {
        code: 'unsupported_language',
        message: langCheck.reason ?? 'Unsupported language for local checker.',
        actionHint: 'Switch the checking language to English (US/UK) or choose LanguageTool in Settings.',
      },
    };
  }

  const issues: CheckIssue[] = [];
  let seq = 1;
  const pushIssue = (
    category: IssueCategory,
    ruleId: string,
    ruleDescription: string,
    message: string,
    offset: number,
    length: number,
    replacements: string[],
  ) => {
    issues.push({
      id: `local-${seq++}`,
      category,
      ruleId,
      ruleDescription,
      message,
      offset,
      length,
      originalText: text.slice(offset, offset + length),
      replacements,
      status: 'open',
    });
  };

  const normalizedLang = language.trim().toLowerCase();
  const isHebrew =
    normalizedLang === 'he' ||
    normalizedLang === 'he-il' ||
    (normalizedLang === 'auto' && /[\u0590-\u05FF]/.test(text));
  const isEnglishLang = normalizedLang === 'en' || normalizedLang.startsWith('en-');
  const hasNonEnglishScriptOrLetters =
    /[À-ÖØ-öø-ÿ\u0100-\u024F\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0B80-\u0BFF\u0D80-\u0DFF\u0E00-\u0E7F\u1200-\u137F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(
      text,
    );

  if (!isHebrew && !isEnglishLang && !(normalizedLang === 'auto' && !hasNonEnglishScriptOrLetters)) {
    return {
      ok: true,
      providerId: 'local-basic',
      providerLabel: 'Built-in Local Basic Checker (Offline)',
      isExternal: false,
      detectedLanguage: {
        code: language,
        name: language,
      },
      issues: [],
      warnings: [],
    };
  }

  if (isHebrew) {
    // Hebrew spelling typos
    const heWordRegex = /[\u0590-\u05FF]+/g;
    let heMatch: RegExpExecArray | null;
    while ((heMatch = heWordRegex.exec(text)) !== null) {
      const word = heMatch[0];
      const typo = HEBREW_TYPOS[word];
      if (typo) {
        pushIssue(
          'spelling',
          'LOCAL_HE_SPELLING',
          'Hebrew spelling check',
          typo.message,
          heMatch.index,
          word.length,
          [typo.replacement],
        );
      }
    }

    // Hebrew grammar & style rules
    for (const rule of HEBREW_GRAMMAR_RULES) {
      const re = new RegExp(rule.pattern.source, rule.pattern.flags);
      let gMatch: RegExpExecArray | null;
      while ((gMatch = re.exec(text)) !== null) {
        pushIssue(
          rule.category,
          rule.ruleId,
          'Hebrew grammar & style',
          rule.message,
          gMatch.index,
          gMatch[0].length,
          [rule.replacement],
        );
      }
    }

    // Repeated consecutive Hebrew words
    const heRepeatRegex = /([\u0590-\u05FF]+)\s+\1(?=\s|[.,!?;:]|$)/g;
    let heRepMatch: RegExpExecArray | null;
    while ((heRepMatch = heRepeatRegex.exec(text)) !== null) {
      pushIssue(
        'grammar',
        'LOCAL_HE_REPEATED_WORD',
        'Repeated word',
        `מילה כפולה "${heRepMatch[1]}". מומלץ למחוק את הכפילות.`,
        heRepMatch.index,
        heRepMatch[0].length,
        [heRepMatch[1]],
      );
    }

    // Space before punctuation
    const heSpacePunct = /([\u0590-\u05FF0-9]+)\s+([,.;:!?])/g;
    let hePunctMatch: RegExpExecArray | null;
    while ((hePunctMatch = heSpacePunct.exec(text)) !== null) {
      const fullStart = hePunctMatch.index + hePunctMatch[1].length;
      const spanLen = hePunctMatch[0].length - hePunctMatch[1].length;
      pushIssue(
        'punctuation',
        'LOCAL_HE_SPACE_BEFORE_PUNCT',
        'Whitespace before punctuation',
        `הסר רווח מיותר לפני "${hePunctMatch[2]}".`,
        fullStart,
        spanLen,
        [hePunctMatch[2]],
      );
    }

    // Double spaces
    const heMultiSpace = /([\u0590-\u05FF0-9,.;:!?]) {2,}([\u0590-\u05FF0-9])/g;
    let heSpaceMatch: RegExpExecArray | null;
    while ((heSpaceMatch = heMultiSpace.exec(text)) !== null) {
      const spaceStart = heSpaceMatch.index + heSpaceMatch[1].length;
      const spaceLen = heSpaceMatch[0].length - heSpaceMatch[1].length - heSpaceMatch[2].length;
      pushIssue(
        'punctuation',
        'LOCAL_HE_DOUBLE_SPACE',
        'Multiple spaces',
        'רווחים כפולים בין מילים; השתמש ברווח יחיד.',
        spaceStart,
        spaceLen,
        [' '],
      );
    }

    // Missing terminal period for multi-word Hebrew sentences
    const heWordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    if (heWordCount >= 4) {
      const endMatch = text.match(/([\u0590-\u05FFA-Za-z0-9]+)\s*$/);
      if (endMatch) {
        const token = endMatch[1];
        const start = text.lastIndexOf(token);
        pushIssue(
          'punctuation',
          'LOCAL_HE_END_PERIOD',
          'Terminal punctuation',
          'הוסף נקודה בסוף המשפט.',
          start,
          token.length,
          [`${token}.`],
        );
      }
    }

    // 13. Suggested synonyms for repeated or vague/overused words (orange underline)
    issues.sort((a, b) => a.offset - b.offset);
    return {
      ok: true,
      providerId: 'local-basic',
      providerLabel: 'Built-in Local Checker (Hebrew)',
      isExternal: false,
      detectedLanguage: {
        code: 'he-IL',
        name: 'Hebrew (עברית)',
      },
      issues,
      warnings: [
        'Running built-in Hebrew spelling, grammar, and punctuation rules offline.',
      ],
    };
  }

  // 1. Dictionary misspellings, missing apostrophes & fuzzy English spellcheck
  const wordRegex = /\b[A-Za-z]+\b/g;
  let wordMatch: RegExpExecArray | null;
  while ((wordMatch = wordRegex.exec(text)) !== null) {
    const raw = wordMatch[0];
    const lower = raw.toLowerCase();
    const entry = MISSPELLINGS[lower];
    if (entry) {
      pushIssue(
        'spelling',
        `LOCAL_SPELLING_${lower.toUpperCase()}`,
        'Common spelling or contraction check',
        entry.message,
        wordMatch.index,
        raw.length,
        [matchCase(raw, entry.replacement)],
      );
      continue;
    }

    if (!isKnownEnglishWord(lower) && raw.length >= 2) {
      const prefix = text.slice(0, wordMatch.index);
      const atSentenceStart = prefix.trim().length === 0 || /(?:[.!?)]|\n)\s*$/.test(prefix);
      const isCapitalized = raw[0] === raw[0].toUpperCase() && raw[0] !== raw[0].toLowerCase();
      if (isCapitalized && !atSentenceStart) continue;

      const candidates = suggestEnglishSpelling(lower).map((c) => matchCase(raw, c));
      if (candidates.length > 0 && candidates[0] !== raw) {
        const isKnownShortcut = Object.prototype.hasOwnProperty.call(FUZZY_SHORTCUTS, lower);
        pushIssue(
          'spelling',
          isKnownShortcut ? 'LOCAL_SHORTCUT_SPELLING' : 'LOCAL_FUZZY_SPELLING',
          'Spelling check',
          `Possible spelling mistake. Did you mean "${candidates[0]}"?`,
          wordMatch.index,
          raw.length,
          candidates,
        );
      }
    }
  }

  // 2. Repeated consecutive words (e.g. "the the")
  const repeatRegex = /\b([A-Za-z]+)\s+\1\b/gi;
  let repeatMatch: RegExpExecArray | null;
  while ((repeatMatch = repeatRegex.exec(text)) !== null) {
    pushIssue(
      'grammar',
      'LOCAL_REPEATED_WORD',
      'Repeated word',
      `Repeated word "${repeatMatch[1]}". Remove the duplicate.`,
      repeatMatch.index,
      repeatMatch[0].length,
      [repeatMatch[1]],
    );
  }

  // 3. Standalone lowercase "i"
  const standaloneIRegex = /(^|[^A-Za-z0-9_'])i(?![A-Za-z0-9_'])/g;
  let iMatch: RegExpExecArray | null;
  while ((iMatch = standaloneIRegex.exec(text)) !== null) {
    const offset = iMatch.index + iMatch[1].length;
    pushIssue(
      'grammar',
      'LOCAL_UPPERCASE_I',
      'Capitalization of pronoun "I"',
      'The pronoun "I" should always be capitalized.',
      offset,
      1,
      ['I'],
    );
  }

  // 4. Indefinite article "a" vs "an"
  const articleRegex = /\b(a|an)\s+([A-Za-z]{2,})\b/gi;
  let articleMatch: RegExpExecArray | null;
  while ((articleMatch = articleRegex.exec(text)) !== null) {
    const article = articleMatch[1];
    const nextWord = articleMatch[2];
    const shouldBeAn = expectsAn(nextWord);
    const isAn = article.toLowerCase() === 'an';
    if (shouldBeAn && !isAn) {
      pushIssue(
        'grammar',
        'LOCAL_ARTICLE_AN',
        'Indefinite article agreement',
        `Use "an" before "${nextWord}" because it begins with a vowel sound.`,
        articleMatch.index,
        article.length,
        [matchCase(article, 'an')],
      );
    } else if (!shouldBeAn && isAn) {
      pushIssue(
        'grammar',
        'LOCAL_ARTICLE_A',
        'Indefinite article agreement',
        `Use "a" before "${nextWord}" because it begins with a consonant sound.`,
        articleMatch.index,
        article.length,
        [matchCase(article, 'a')],
      );
    }
  }

  // 5. Space before punctuation (e.g. "proposal ,")
  const spaceBeforePunctRegex = /\b([A-Za-z0-9]+)\s+([,.;:!?])/g;
  let punctMatch: RegExpExecArray | null;
  while ((punctMatch = spaceBeforePunctRegex.exec(text)) !== null) {
    const fullStart = punctMatch.index + punctMatch[1].length;
    const spanLen = punctMatch[0].length - punctMatch[1].length;
    pushIssue(
      'punctuation',
      'LOCAL_SPACE_BEFORE_PUNCT',
      'Whitespace before punctuation',
      `Remove the extra space before "${punctMatch[2]}".`,
      fullStart,
      spanLen,
      [punctMatch[2]],
    );
  }

  // 6. Double spaces between words
  const multiSpaceRegex = /([A-Za-z0-9,.;:!?]) {2,}([A-Za-z0-9])/g;
  let spaceMatch: RegExpExecArray | null;
  while ((spaceMatch = multiSpaceRegex.exec(text)) !== null) {
    const spaceStart = spaceMatch.index + spaceMatch[1].length;
    const spaceLen = spaceMatch[0].length - spaceMatch[1].length - spaceMatch[2].length;
    pushIssue(
      'punctuation',
      'LOCAL_DOUBLE_SPACE',
      'Multiple spaces',
      'Multiple consecutive spaces between words; use a single space.',
      spaceStart,
      spaceLen,
      [' '],
    );
  }

  // 7. Lowercase letter starting a sentence (at start, after terminal punctuation, or on a new line)
  const sentenceCapRegex = /(?:^|[.!?]\s+|\r?\n\s*)([a-z])/g;
  let capMatch: RegExpExecArray | null;
  while ((capMatch = sentenceCapRegex.exec(text)) !== null) {
    const letterOffset = capMatch.index + capMatch[0].length - 1;
    const letter = capMatch[1];
    pushIssue(
      'punctuation',
      'LOCAL_SENTENCE_CAPITALIZATION',
      'Sentence capitalization',
      'Capitalize the first letter of a sentence.',
      letterOffset,
      1,
      [letter.toUpperCase()],
    );
  }

  // 8. Wordy phrases (style)
  for (const rule of WORDY_PHRASES) {
    let styleMatch: RegExpExecArray | null;
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    while ((styleMatch = re.exec(text)) !== null) {
      pushIssue(
        'style',
        'LOCAL_WORDY_PHRASE',
        'Conciseness suggestion',
        rule.message,
        styleMatch.index,
        styleMatch[0].length,
        [matchCase(styleMatch[0], rule.replacement)],
      );
    }
  }

  // 9. Subject-verb agreement & pronoun case
  const svRules: Array<{ pattern: RegExp; group: number; repl: string; msg: string }> = [
    {
      pattern: /\b(She|He|It)\s+(don't)\b/gi,
      group: 2,
      repl: "doesn't",
      msg: 'Use "doesn\'t" with singular third-person subjects.',
    },
    {
      pattern: /\b(They|We|You)\s+(was)\b/gi,
      group: 2,
      repl: 'were',
      msg: 'Use "were" with plural or second-person subjects.',
    },
    {
      pattern: /\b(She|He|It)\s+(are)\b/gi,
      group: 2,
      repl: 'is',
      msg: 'Use "is" with singular third-person subjects.',
    },
    {
      pattern: /\b(I)\s+(is)\b/g,
      group: 2,
      repl: 'am',
      msg: 'Use "am" with the subject "I".',
    },
  ];
  for (const rule of svRules) {
    const re = new RegExp(rule.pattern.source, rule.pattern.flags);
    let svMatch: RegExpExecArray | null;
    while ((svMatch = re.exec(text)) !== null) {
      const target = svMatch[rule.group];
      const offset = svMatch.index + svMatch[0].lastIndexOf(target);
      pushIssue(
        'grammar',
        'LOCAL_SUBJECT_VERB',
        'Subject-verb agreement',
        rule.msg,
        offset,
        target.length,
        [matchCase(target, rule.repl)],
      );
    }
  }

  // 10. Missing period after closing parenthesis before a new sentence
  const parenPeriodRegex = /(\))\s+(?=[A-Z][a-z]+)/g;
  let parenMatch: RegExpExecArray | null;
  while ((parenMatch = parenPeriodRegex.exec(text)) !== null) {
    pushIssue(
      'punctuation',
      'LOCAL_PAREN_PERIOD',
      'Punctuation after parenthesis',
      'Add a period after the closing parenthesis before starting a new sentence.',
      parenMatch.index,
      1,
      [').'],
    );
  }

  // 11. Possessive noun before modifier + plural noun (e.g. "the garment basic attributes")
  const possessiveRegex = /\bthe\s+(garment|product|shirt|jacket|dress|user|company|system)\s+(basic|main|key|core|primary|default)\s+[a-z]+s\b/gi;
  let possMatch: RegExpExecArray | null;
  while ((possMatch = possessiveRegex.exec(text)) !== null) {
    const noun = possMatch[1];
    const nounStart = possMatch.index + possMatch[0].toLowerCase().indexOf(noun.toLowerCase());
    pushIssue(
      'grammar',
      'LOCAL_POSSESSIVE_NOUN',
      'Check wording',
      `Use the possessive form "${noun}'s".`,
      nounStart,
      noun.length,
      [`${noun}'s`],
    );
  }

  // 12. Missing terminal period on multi-word lines/sentences (>= 4 words)
  let lineCursor = 0;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineWords = line.trim() ? line.trim().split(/\s+/).length : 0;
    if (lineWords >= 4) {
      const endMatch = line.match(/([A-Za-z0-9]+)\s*$/);
      if (endMatch) {
        const token = endMatch[1];
        const tokenOffsetInLine = line.lastIndexOf(token);
        const start = lineCursor + tokenOffsetInLine;
        const alreadyCovered = issues.some(
          (prev) => start < prev.offset + prev.length && prev.offset < start + token.length,
        );
        if (!alreadyCovered) {
          pushIssue(
            'punctuation',
            'LOCAL_END_PERIOD',
            'Terminal punctuation',
            'Add a period at the end of the sentence.',
            start,
            token.length,
            [`${token}.`],
          );
        }
      }
    }
    lineCursor += line.length + (text.slice(lineCursor + line.length, lineCursor + line.length + 2).startsWith('\r\n') ? 2 : 1);
  }

  // 13. Suggested synonyms for repeated or vague/overused words (orange underline)
  const synTokenRegex = /\b([A-Za-z]+)\b/g;
  const seenCounts = new Map<string, number>();
  const allSynMatches: Array<{ word: string; lower: string; index: number }> = [];
  let synMatch: RegExpExecArray | null;
  while ((synMatch = synTokenRegex.exec(text)) !== null) {
    const word = synMatch[1];
    const lower = word.toLowerCase();
    seenCounts.set(lower, (seenCounts.get(lower) ?? 0) + 1);
    allSynMatches.push({ word, lower, index: synMatch.index });
  }

  const seenOnce = new Set<string>();
  for (const token of allSynMatches) {
    const suggestions = suggestSynonyms(token.lower);
    if (suggestions.length === 0) continue;

    const isRepeated = (seenCounts.get(token.lower) ?? 0) >= 2 && seenOnce.has(token.lower);
    seenOnce.add(token.lower);

    if (!isRepeated && !isAlwaysSynonymCandidate(token.lower)) {
      continue;
    }
    if (isProtectedSynonymCollocation(text, token.index, token.word)) {
      continue;
    }

    const overlapsExisting = issues.some(
      (prev) =>
        token.index < prev.offset + prev.length && prev.offset < token.index + token.word.length,
    );
    if (overlapsExisting) continue;

    const isCapitalized = token.word[0] >= 'A' && token.word[0] <= 'Z';
    const casedSuggestions = suggestions.map((s) =>
      isCapitalized ? s[0].toUpperCase() + s.slice(1) : s,
    );

    pushIssue(
      'synonym',
      'LOCAL_SYNONYM_SUGGESTION',
      'Suggested synonyms',
      isRepeated
        ? `"${token.word}" is repeated nearby. Consider a synonym for variety.`
        : `Consider a more precise synonym for "${token.word}".`,
      token.index,
      token.word.length,
      casedSuggestions,
    );
  }

  issues.sort((a, b) => a.offset - b.offset);

  // Deduplicate overlapping issues (keep first)
  const deduped: CheckIssue[] = [];
  for (const issue of issues) {
    const overlaps = deduped.some(
      (prev) => issue.offset < prev.offset + prev.length && prev.offset < issue.offset + issue.length,
    );
    if (!overlaps) {
      deduped.push(issue);
    }
  }

  return {
    ok: true,
    providerId: 'local-basic',
    providerLabel: 'Built-in Local Basic Checker (Offline)',
    isExternal: false,
    detectedLanguage: {
      code: language === 'auto' ? 'en-US' : language,
      name: 'English (Local Basic Rules)',
    },
    issues: deduped,
    warnings: [
      'Running offline with built-in deterministic English rules and common typo checks. Switch to LanguageTool in Settings for deep grammar & multi-language coverage.',
    ],
  };
}
