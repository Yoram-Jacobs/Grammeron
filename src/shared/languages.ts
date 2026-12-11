import { getTranslateProvider } from './providerRegistry';
import type { CheckProviderId, LanguageOption, TranslateProviderId } from './types';

export const DEFAULT_CHECK_LANGUAGES: LanguageOption[] = [
  { code: 'auto', name: 'Auto-detect' },
  { code: 'en-US', name: 'English (US)' },
  { code: 'en-GB', name: 'English (UK)' },
  { code: 'en-CA', name: 'English (Canada)' },
  { code: 'en-AU', name: 'English (Australia)' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de-DE', name: 'German (Germany)' },
  { code: 'pt-BR', name: 'Portuguese (Brazil)' },
  { code: 'pt-PT', name: 'Portuguese (Portugal)' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl-PL', name: 'Polish' },
  { code: 'ru-RU', name: 'Russian' },
  { code: 'uk-UA', name: 'Ukrainian' },
  { code: 'ja-JP', name: 'Japanese' },
  { code: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'da-DK', name: 'Danish' },
  { code: 'sv', name: 'Swedish' },
  { code: 'he-IL', name: 'Hebrew (עברית)' },
  { code: 'th-TH', name: 'Thai (ภาษาไทย)' },
  { code: 'am-ET', name: 'Amharic (አማርኛ)' },
  { code: 'ne-NP', name: 'Nepali (नेपाली)' },
  { code: 'ko-KR', name: 'Korean (한국어)' },
  { code: 'ar', name: 'Arabic (العربية)' },
  { code: 'si-LK', name: 'Sinhala (සිංහල)' },
  { code: 'ta-IN', name: 'Tamil (தமிழ்)' },
  { code: 'fil-PH', name: 'Filipino (Tagalog)' },
  { code: 'vi-VN', name: 'Vietnamese (Tiếng Việt)' },
];

export const LOCAL_CHECK_SUPPORTED_CODES = new Set([
  'auto',
  'en',
  'en-US',
  'en-GB',
  'en-CA',
  'en-AU',
  'he',
  'he-IL',
]);

export const TRANSLATE_LANGUAGES: LanguageOption[] = [
  { code: 'auto', name: 'Auto-detect' },
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'ru', name: 'Russian' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'ja', name: 'Japanese' },
  { code: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'ko', name: 'Korean (한국어)' },
  { code: 'ar', name: 'Arabic (العربية)' },
  { code: 'he', name: 'Hebrew (עברית)' },
  { code: 'sv', name: 'Swedish' },
  { code: 'da', name: 'Danish' },
  { code: 'th', name: 'Thai (ภาษาไทย)' },
  { code: 'am', name: 'Amharic (አማርኛ)' },
  { code: 'ne', name: 'Nepali (नेपाली)' },
  { code: 'si', name: 'Sinhala (සිංහල)' },
  { code: 'ta', name: 'Tamil (தமிழ்)' },
  { code: 'fil', name: 'Filipino' },
  { code: 'vi', name: 'Vietnamese (Tiếng Việt)' },
];

export function isRtlLanguage(code: string): boolean {
  const lower = code.trim().toLowerCase();
  return lower === 'he' || lower.startsWith('he-') || lower === 'ar' || lower.startsWith('ar-');
}

/**
 * Resolves HTML `dir` and BCP-47 `lang` attributes from selected language code
 * and sample text so browsers choose native Hebrew, Arabic, Amharic/Ethiopic,
 * or Nepali/Devanagari fonts instead of falling back to incompatible Latin serif fonts.
 */
export function resolveTextPresentation(
  code: string,
  text = '',
): { dir: 'rtl' | 'ltr'; lang?: string } {
  const trimmed = code.trim();
  const lower = trimmed.toLowerCase();
  const hasHebrew = /[\u0590-\u05FF]/.test(text);
  const hasArabic = /[\u0600-\u06FF]/.test(text);
  const hasEthiopic = /[\u1200-\u137F]/.test(text);
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasHangul = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text);
  const hasSinhala = /[\u0D80-\u0DFF]/.test(text);
  const hasTamil = /[\u0B80-\u0BFF]/.test(text);

  if (lower === 'he' || lower.startsWith('he-')) {
    return { dir: 'rtl', lang: trimmed };
  }
  if (lower === 'ar' || lower.startsWith('ar-')) {
    return { dir: 'rtl', lang: trimmed };
  }
  if (lower === 'am' || lower.startsWith('am-')) {
    return { dir: 'ltr', lang: trimmed };
  }
  if (lower === 'ne' || lower.startsWith('ne-')) {
    return { dir: 'ltr', lang: trimmed };
  }
  if (lower === 'si' || lower.startsWith('si-')) {
    return { dir: 'ltr', lang: trimmed };
  }
  if (lower === 'ta' || lower.startsWith('ta-')) {
    return { dir: 'ltr', lang: trimmed };
  }
  if (lower === 'vi' || lower.startsWith('vi-')) {
    return { dir: 'ltr', lang: trimmed };
  }
  if (hasHebrew && !hasArabic) {
    return { dir: 'rtl', lang: 'he' };
  }
  if (hasArabic && !hasHebrew) {
    return { dir: 'rtl', lang: 'ar' };
  }
  if (hasHebrew || hasArabic) {
    return { dir: 'rtl', lang: hasHebrew ? 'he' : 'ar' };
  }
  if (hasEthiopic) {
    return { dir: 'ltr', lang: 'am' };
  }
  if (hasDevanagari && (!trimmed || lower === 'auto')) {
    return { dir: 'ltr', lang: 'ne' };
  }
  if (hasHangul) {
    return { dir: 'ltr', lang: 'ko' };
  }
  if (hasSinhala) {
    return { dir: 'ltr', lang: 'si' };
  }
  if (hasTamil) {
    return { dir: 'ltr', lang: 'ta' };
  }
  return {
    dir: isRtlLanguage(trimmed) ? 'rtl' : 'ltr',
    lang: trimmed && lower !== 'auto' ? trimmed : undefined,
  };
}

export const TRANSLATE_TARGET_LANGUAGES: LanguageOption[] = TRANSLATE_LANGUAGES.filter(
  (lang) => lang.code !== 'auto',
);

export function isCheckLanguageSupported(
  providerId: CheckProviderId,
  languageCode: string,
  supportedList?: LanguageOption[],
): { supported: boolean; reason?: string } {
  const normalized = languageCode.trim();
  if (!normalized) {
    return { supported: false, reason: 'No checking language was selected.' };
  }
  if (providerId === 'local-basic') {
    if (LOCAL_CHECK_SUPPORTED_CODES.has(normalized)) {
      return { supported: true };
    }
    return {
      supported: false,
      reason: `The Built-in Local Basic Checker only supports English (en-US, en-GB, en-CA, en-AU). "${normalized}" requires LanguageTool or an OpenAI-compatible checker.`,
    };
  }
  if (supportedList && supportedList.length > 0 && normalized !== 'auto') {
    const match = supportedList.some(
      (lang) => lang.code.toLowerCase() === normalized.toLowerCase(),
    );
    if (!match) {
      return {
        supported: false,
        reason: `Language "${normalized}" is not listed as supported by the active checking provider.`,
      };
    }
  }
  return { supported: true };
}

export function supportsAutoDetectTranslation(providerId: TranslateProviderId): boolean {
  return getTranslateProvider(providerId).supportsAutoDetect;
}

export function validateTranslationLanguages(
  providerId: TranslateProviderId,
  sourceLang: string,
  targetLang: string,
): { valid: boolean; reason?: string; actionHint?: string } {
  const src = sourceLang.trim();
  const tgt = targetLang.trim();

  if (!src || !tgt) {
    return {
      valid: false,
      reason: 'Select both a source language and a target language.',
    };
  }

  if (tgt === 'auto') {
    return {
      valid: false,
      reason: 'Target language cannot be "Auto-detect". Choose a specific output language.',
    };
  }

  if (src === 'auto' && !supportsAutoDetectTranslation(providerId)) {
    return {
      valid: false,
      reason: 'MyMemory Public API requires an explicit source language and does not accept "auto".',
      actionHint: 'Pick the source language (for example, English), or switch to LibreTranslate, DeepL, or an OpenAI-compatible provider.',
    };
  }

  if (src.toLowerCase() === tgt.toLowerCase()) {
    return {
      valid: false,
      reason: 'Source and target languages are the same. Choose a different target language.',
    };
  }

  return { valid: true };
}

export function getLanguageName(code: string, list: LanguageOption[] = DEFAULT_CHECK_LANGUAGES): string {
  const found = list.find((item) => item.code.toLowerCase() === code.toLowerCase());
  return found ? found.name : code;
}
