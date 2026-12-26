import { TRANSLATE_LANGUAGES, TRANSLATE_TARGET_LANGUAGES } from './languages';

const CANONICAL_CODES = TRANSLATE_LANGUAGES.map((l) => l.code).filter((c) => c !== 'auto');

const ALIAS_TO_CANONICAL: Record<string, string> = {
  iw: 'he',
  tl: 'fil',
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh-sg': 'zh-CN',
  'zh-tw': 'zh-CN',
  'zh-hk': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-hant': 'zh-CN',
};

const UNIQUE_SCRIPTS: Array<{ code: string; regex: RegExp }> = [
  { code: 'he', regex: /[\u0590-\u05FF]/g },
  { code: 'ar', regex: /[\u0600-\u06FF]/g },
  { code: 'am', regex: /[\u1200-\u137F]/g },
  { code: 'ne', regex: /[\u0900-\u097F]/g },
  { code: 'ko', regex: /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g },
  { code: 'si', regex: /[\u0D80-\u0DFF]/g },
  { code: 'ta', regex: /[\u0B80-\u0BFF]/g },
  { code: 'th', regex: /[\u0E00-\u0E7F]/g },
  { code: 'ja', regex: /[\u3040-\u309F\u30A0-\u30FF]/g },
];

const CJK_UNIFIED_RE = /[\u4E00-\u9FFF]/g;
const CYRILLIC_RE = /[\u0400-\u04FF]/g;
const LATIN_RE = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/g;

const LATIN_DIACRITICS: Record<string, { unique?: RegExp; common?: RegExp }> = {
  vi: {
    unique:
      /[ăâđêôơưĂÂĐÊÔƠƯàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/g,
  },
  pl: { unique: /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g },
  de: { unique: /[ßẞ]/g, common: /[äöüÄÖÜ]/g },
  es: { unique: /[ñÑ¿¡]/g, common: /[áéíóúü]/g },
  pt: { unique: /[ãõÃÕ]/g, common: /[çáàâéêíóôú]/g },
  fr: { unique: /[œæŒÆ]/g, common: /[çàâèéêëîïôùûüÿ]/g },
  it: { common: /[àèéìíîòóùú]/g },
  da: { unique: /[æøÆØ]/g, common: /[åÅ]/g },
  sv: { common: /[åäöÅÄÖ]/g },
};

const STOPWORDS: Record<string, Set<string>> = {
  en: new Set([
    'the', 'is', 'are', 'am', 'was', 'were', 'do', 'does', 'did', 'you', 'i', 'we', 'they',
    'he', 'she', 'it', 'this', 'that', 'what', 'where', 'when', 'why', 'how', 'can', 'could',
    'would', 'should', 'will', 'have', 'has', 'had', 'not', 'and', 'but', 'or', 'for', 'with',
    'from', 'please', 'thank', 'thanks', 'hello', 'yes', 'no', 'switch', 'language', 'languages',
    'translation', 'translate',
  ]),
  es: new Set([
    'el', 'la', 'los', 'las', 'un', 'una', 'es', 'son', 'está', 'están', 'estoy', 'yo', 'tú',
    'nosotros', 'ellos', 'qué', 'como', 'cómo', 'dónde', 'cuándo', 'por', 'para', 'con', 'sin',
    'pero', 'porque', 'hola', 'gracias', 'buenos', 'buenas', 'sí', 'no', 'quiero', 'tengo',
    'puedo', 'hablar', 'traducir',
  ]),
  fr: new Set([
    'le', 'la', 'les', 'un', 'une', 'des', 'est', 'sont', 'suis', 'je', 'tu', 'il', 'elle',
    'nous', 'vous', 'ils', 'ce', 'cette', 'qui', 'que', 'quoi', 'où', 'quand', 'comment',
    'pour', 'avec', 'sans', 'mais', 'pas', 'bonjour', 'merci', 'oui', 'non', 'très', 'bien',
    'parler', 'traduire',
  ]),
  de: new Set([
    'der', 'die', 'das', 'ein', 'eine', 'einen', 'ist', 'sind', 'bin', 'ich', 'du', 'wir', 'ihr',
    'sie', 'es', 'was', 'wo', 'wann', 'warum', 'wie', 'und', 'oder', 'aber', 'nicht', 'für',
    'mit', 'von', 'hallo', 'danke', 'bitte', 'ja', 'nein', 'gut', 'sprechen', 'übersetzen',
  ]),
  it: new Set([
    'il', 'lo', 'la', 'gli', 'le', 'un', 'una', 'è', 'sono', 'sei', 'io', 'tu', 'noi', 'voi',
    'che', 'chi', 'dove', 'quando', 'perché', 'come', 'per', 'con', 'senza', 'ma', 'non',
    'ciao', 'grazie', 'prego', 'sì', 'buongiorno', 'molto', 'bene', 'parlare', 'tradurre',
  ]),
  pt: new Set([
    'o', 'a', 'os', 'as', 'um', 'uma', 'é', 'são', 'estou', 'está', 'eu', 'você', 'nós', 'eles',
    'que', 'quem', 'onde', 'quando', 'como', 'por', 'para', 'com', 'sem', 'mas', 'não', 'sim',
    'olá', 'oi', 'obrigado', 'obrigada', 'bom', 'muito', 'falar', 'traduzir',
  ]),
  nl: new Set([
    'de', 'het', 'een', 'is', 'zijn', 'ben', 'ik', 'jij', 'je', 'wij', 'we', 'zij', 'dat',
    'dit', 'wat', 'waar', 'wanneer', 'waarom', 'hoe', 'en', 'of', 'maar', 'niet', 'voor',
    'met', 'van', 'hallo', 'dank', 'alsjeblieft', 'ja', 'nee', 'goed', 'spreken', 'vertalen',
  ]),
  pl: new Set([
    'i', 'w', 'z', 'na', 'do', 'nie', 'tak', 'jest', 'są', 'się', 'co', 'kto', 'gdzie',
    'kiedy', 'dlaczego', 'jak', 'czy', 'ale', 'dla', 'cześć', 'dziękuję', 'proszę', 'bardzo',
    'dobrze', 'mówić', 'tłumaczyć', 'ten', 'ta', 'to',
  ]),
  sv: new Set([
    'och', 'det', 'är', 'jag', 'du', 'vi', 'ni', 'de', 'som', 'en', 'ett', 'inte', 'för',
    'med', 'på', 'av', 'vad', 'var', 'när', 'hur', 'varför', 'hej', 'tack', 'ja', 'nej', 'bra',
  ]),
  da: new Set([
    'og', 'det', 'er', 'jeg', 'du', 'vi', 'de', 'en', 'et', 'ikke', 'for', 'med', 'på', 'af',
    'hvad', 'hvor', 'hvornår', 'hvordan', 'hvorfor', 'hej', 'tak', 'ja', 'nej', 'godt',
  ]),
  fil: new Set([
    'ang', 'ng', 'sa', 'mga', 'si', 'ni', 'ko', 'mo', 'ikaw', 'ako', 'siya', 'kami', 'tayo',
    'sila', 'ito', 'iyan', 'iyon', 'hindi', 'oo', 'salamat', 'kumusta', 'saan', 'ano', 'paano',
    'bakit', 'kailan', 'po', 'ba', 'naman', 'pero', 'at',
  ]),
  vi: new Set([
    'tôi', 'bạn', 'anh', 'chị', 'em', 'chúng', 'là', 'có', 'không', 'của', 'và', 'nhưng',
    'cho', 'với', 'này', 'đó', 'gì', 'đâu', 'nào', 'sao', 'xin', 'chào', 'cảm', 'ơn', 'vâng',
  ]),
  ru: new Set([
    'и', 'в', 'не', 'на', 'я', 'ты', 'он', 'она', 'мы', 'вы', 'они', 'что', 'это', 'как',
    'где', 'когда', 'почему', 'кто', 'да', 'нет', 'спасибо', 'пожалуйста', 'привет', 'хорошо',
    'очень', 'для', 'но', 'или', 'из',
  ]),
  uk: new Set([
    'і', 'та', 'в', 'у', 'не', 'на', 'я', 'ти', 'він', 'вона', 'ми', 'ви', 'вони', 'що', 'це',
    'як', 'де', 'коли', 'чому', 'хто', 'так', 'ні', 'дякую', 'будь', 'ласка', 'привіт', 'добре',
    'дуже', 'для', 'але', 'або', 'чи', 'зі',
  ]),
};

export function normalizeTranslateCode(code: string): string {
  const trimmed = (code || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (ALIAS_TO_CANONICAL[lower]) {
    return ALIAS_TO_CANONICAL[lower];
  }
  const exact = CANONICAL_CODES.find((c) => c.toLowerCase() === lower);
  if (exact) return exact;

  const base = lower.split(/[-_]/)[0];
  if (ALIAS_TO_CANONICAL[base]) {
    return ALIAS_TO_CANONICAL[base];
  }
  const baseMatch = CANONICAL_CODES.find((c) => c.toLowerCase() === base);
  return baseMatch ?? trimmed;
}

function countMatches(text: string, regex: RegExp): number {
  const m = text.match(regex);
  return m ? m.length : 0;
}

function detectDistinctScriptCode(text: string, candidates: string[]): string | null {
  const candidateSet = new Set(candidates.map(normalizeTranslateCode));

  let bestCode: string | null = null;
  let bestCount = 0;

  for (const script of UNIQUE_SCRIPTS) {
    if (!candidateSet.has(script.code)) continue;
    const count = countMatches(text, script.regex);
    if (count > bestCount) {
      bestCount = count;
      bestCode = script.code;
    }
  }

  if (candidateSet.has('zh-CN')) {
    const cjkCount = countMatches(text, CJK_UNIFIED_RE);
    // Prefer Japanese only when Kana characters are present; otherwise treat CJK Hanzi as Chinese.
    const kanaCount = candidateSet.has('ja') ? countMatches(text, /[\u3040-\u30FF]/g) : 0;
    if (cjkCount > 0 && kanaCount === 0 && cjkCount > bestCount) {
      bestCount = cjkCount;
      bestCode = 'zh-CN';
    }
  }

  if (bestCount > 0 && bestCode) {
    return bestCode;
  }

  const cyrillicCount = countMatches(text, CYRILLIC_RE);
  if (cyrillicCount > 0 && (candidateSet.has('ru') || candidateSet.has('uk'))) {
    if (candidateSet.has('ru') && !candidateSet.has('uk')) return 'ru';
    if (candidateSet.has('uk') && !candidateSet.has('ru')) return 'uk';
  }

  return null;
}

function scoreWithinSameScript(text: string, candidates: string[]): { winner: string | null; margin: number } {
  const normalizedCandidates = Array.from(new Set(candidates.map(normalizeTranslateCode)));
  if (normalizedCandidates.length === 0) return { winner: null, margin: 0 };

  const words = (text.toLowerCase().match(/[\p{L}\p{M}']+/gu) ?? []).map((w) =>
    w.replace(/^'+|'+$/g, ''),
  );
  const scores = new Map<string, number>();

  for (const lang of normalizedCandidates) {
    let score = 0;
    if (lang === 'uk') {
      score += countMatches(text, /[іїєґІЇЄҐ]/g) * 6;
    } else if (lang === 'ru') {
      score += countMatches(text, /[ыэъёЫЭЪЁ]/g) * 6;
    } else {
      const diacritic = LATIN_DIACRITICS[lang];
      if (diacritic?.unique) {
        score += countMatches(text, diacritic.unique) * 6;
      }
      if (diacritic?.common) {
        score += countMatches(text, diacritic.common) * 2;
      }
    }

    const sw = STOPWORDS[lang];
    if (sw && words.length > 0) {
      for (const word of words) {
        if (sw.has(word)) {
          score += 2;
        }
      }
    }
    scores.set(lang, score);
  }

  const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || ranked[0][1] <= 0) {
    return { winner: null, margin: 0 };
  }
  const secondScore = ranked[1]?.[1] ?? 0;
  const margin = ranked[0][1] - secondScore;
  return margin >= 2 ? { winner: ranked[0][0], margin } : { winner: null, margin: 0 };
}

function matchCandidateFromOption(canonicalCode: string, options: string[]): string | null {
  const norm = normalizeTranslateCode(canonicalCode).toLowerCase();
  for (const opt of options) {
    if (normalizeTranslateCode(opt).toLowerCase() === norm) {
      return opt;
    }
  }
  return null;
}

/**
 * Detects which language in `candidates` best matches `text`, combining deterministic
 * Unicode script identification, diacritics/stopword scoring for same-script pairs, and
 * optional STT-reported language hints (e.g. Android SpeechRecognizer onLanguageDetection).
 */
export function detectLanguageBetween(
  text: string,
  candidates: string[],
  sttDetectedLang?: string,
): string | null {
  const cleanText = text.trim();
  const concreteCandidates = candidates.filter((c) => c && normalizeTranslateCode(c) !== 'auto');
  if (!cleanText || concreteCandidates.length === 0) return null;

  // 1. Check non-Latin unique scripts (Hebrew, Arabic, Amharic, Nepali, Korean, Sinhala, Tamil, Thai, Japanese, Chinese).
  const nonLatinScript = detectDistinctScriptCode(cleanText, concreteCandidates);
  if (nonLatinScript) {
    return matchCandidateFromOption(nonLatinScript, concreteCandidates);
  }

  // 2. If there is a unique non-Latin script in the text that doesn't match the non-Latin candidates, avoid false Latin match,
  //    but if there is clear Latin text and one candidate is Latin-script while the other is non-Latin (e.g. 'en' vs 'he'),
  //    the Latin candidate wins deterministically.
  const latinCount = countMatches(cleanText, LATIN_RE);
  const cyrillicCount = countMatches(cleanText, CYRILLIC_RE);
  const nonLatinScriptsSet = new Set([
    'he',
    'ar',
    'am',
    'ne',
    'ko',
    'si',
    'ta',
    'th',
    'ja',
    'zh-CN',
    'ru',
    'uk',
  ]);

  if (cyrillicCount > 0) {
    const cyrillicCandidates = concreteCandidates.filter((c) => {
      const n = normalizeTranslateCode(c);
      return n === 'ru' || n === 'uk';
    });
    if (cyrillicCandidates.length === 1) {
      return cyrillicCandidates[0];
    }
    if (cyrillicCandidates.length > 1) {
      const scored = scoreWithinSameScript(cleanText, cyrillicCandidates);
      if (scored.winner) {
        return matchCandidateFromOption(scored.winner, cyrillicCandidates);
      }
    }
  }

  if (latinCount > 0 && cyrillicCount === 0) {
    const latinCandidates = concreteCandidates.filter(
      (c) => !nonLatinScriptsSet.has(normalizeTranslateCode(c)),
    );
    if (latinCandidates.length === 1) {
      return latinCandidates[0];
    }
    if (latinCandidates.length > 1) {
      const scored = scoreWithinSameScript(cleanText, latinCandidates);
      if (scored.winner) {
        return matchCandidateFromOption(scored.winner, latinCandidates);
      }
    }
  }

  // 3. Fall back to STT-reported detected language when it matches one of the allowed candidates.
  if (sttDetectedLang?.trim()) {
    const sttNorm = normalizeTranslateCode(sttDetectedLang);
    const matched = matchCandidateFromOption(sttNorm, concreteCandidates);
    if (matched) {
      return matched;
    }
  }

  return null;
}

export interface LiveDirectionResolution {
  sourceLang: string;
  targetLang: string;
  switched: boolean;
  detectedLang: string | null;
  nextLastPeerLang: string | null;
}

/**
 * Resolves translation direction for a spoken Live Conversation turn.
 * - When both `sourceLang` and `targetLang` are selected (e.g. `he` <-> `en`), detects which
 *   side was spoken and automatically swaps `sourceLang` and `targetLang` when the target
 *   language is heard.
 * - When `sourceLang` is `'auto'`, detects any spoken language and flips `targetLang -> peerLang`
 *   once `targetLang` responds after an earlier peer turn.
 */
export function resolveLiveConversationDirection(args: {
  spokenText: string;
  sourceLang: string;
  targetLang: string;
  lastPeerLang?: string | null;
  sttDetectedLang?: string;
}): LiveDirectionResolution {
  const { spokenText, sourceLang, targetLang, lastPeerLang = null, sttDetectedLang } = args;
  const normSource = normalizeTranslateCode(sourceLang);
  const normTarget = normalizeTranslateCode(targetLang);

  if (normSource !== 'auto' && normTarget !== 'auto' && normSource !== normTarget) {
    const detected = detectLanguageBetween(spokenText, [sourceLang, targetLang], sttDetectedLang);
    if (detected && normalizeTranslateCode(detected) === normTarget) {
      return {
        sourceLang: targetLang,
        targetLang: sourceLang,
        switched: true,
        detectedLang: detected,
        nextLastPeerLang: null,
      };
    }
    return {
      sourceLang,
      targetLang,
      switched: false,
      detectedLang: detected,
      nextLastPeerLang: null,
    };
  }

  // Auto-detect source mode: score against all supported target languages.
  const allTargets = TRANSLATE_TARGET_LANGUAGES.map((l) => l.code);
  const detected = detectLanguageBetween(spokenText, allTargets, sttDetectedLang);
  if (detected && normalizeTranslateCode(detected) === normTarget) {
    if (lastPeerLang && normalizeTranslateCode(lastPeerLang) !== normTarget) {
      return {
        sourceLang: targetLang,
        targetLang: lastPeerLang,
        switched: true,
        detectedLang: detected,
        nextLastPeerLang: null,
      };
    }
    return {
      sourceLang,
      targetLang,
      switched: false,
      detectedLang: detected,
      nextLastPeerLang: lastPeerLang,
    };
  }

  return {
    sourceLang,
    targetLang,
    switched: false,
    detectedLang: detected,
    nextLastPeerLang: detected ?? lastPeerLang,
  };
}
