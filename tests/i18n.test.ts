import { describe, expect, it } from 'vitest';
import {
  formatConnectionTestResult,
  getUiStrings,
  UI_LANGUAGE_OPTIONS,
} from '../src/shared/i18n';

import {
  DEFAULT_CHECK_LANGUAGES,
  resolveTextPresentation,
  TRANSLATE_LANGUAGES,
} from '../src/shared/languages';

describe('i18n connection test localization', () => {
  it('includes Thai across UI languages, check languages, and translate languages', () => {
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'th' && o.nativeLabel === 'ภาษาไทย')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'th-TH')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'th')).toBe(true);

    const th = getUiStrings('th');
    expect(th.settingsTitle).toContain('Grammeron');
    expect(th.guideTitle.length).toBeGreaterThan(0);
    expect(th.translationHeading.length).toBeGreaterThan(0);
    expect(th.menuFile.length).toBeGreaterThan(0);
    expect(
      formatConnectionTestResult(
        {
          ok: true,
          providerLabel: 'OpenRouter AI',
          latencyMs: 210,
          message: 'Endpoint reachable and authorized.',
          code: 'connected',
        },
        th,
      ),
    ).toBe(`${th.connSuccess} (210 ${th.msUnit})`);
  });
  it('provides non-empty connection test messages, clear label, and ms units for all 24 UI languages', () => {
    expect(UI_LANGUAGE_OPTIONS).toHaveLength(24);
    for (const option of UI_LANGUAGE_OPTIONS) {
      const t = getUiStrings(option.code);
      expect(t.clear.trim().length).toBeGreaterThan(0);
      expect(t.readAloud.trim().length).toBeGreaterThan(0);
      if (option.code !== 'en') {
        expect(t.clear).not.toBe('Clear');
        expect(t.readAloud).not.toBe('Read Aloud');
      }
      expect(t.connSuccess.trim().length).toBeGreaterThan(0);
      expect(t.connMissingKey.trim().length).toBeGreaterThan(0);
      expect(t.connAuthRejected.trim().length).toBeGreaterThan(0);
      expect(t.connHttpError.trim().length).toBeGreaterThan(0);
      expect(t.msUnit.trim().length).toBeGreaterThan(0);
      expect(t.translationHeading.trim().length).toBeGreaterThan(0);
      expect(t.fromLabel.trim().length).toBeGreaterThan(0);
      expect(t.toLabel.trim().length).toBeGreaterThan(0);
      expect(t.liveConversation.trim().length).toBeGreaterThan(0);
      expect(t.stopConversation.trim().length).toBeGreaterThan(0);
      expect(t.listeningSpeech.trim().length).toBeGreaterThan(0);
      expect(t.waitingSpeech.trim().length).toBeGreaterThan(0);
      expect(t.readingTranslation.trim().length).toBeGreaterThan(0);
      expect(t.menuFile.trim().length).toBeGreaterThan(0);
      expect(t.menuEdit.trim().length).toBeGreaterThan(0);
      expect(t.menuView.trim().length).toBeGreaterThan(0);
      expect(t.menuWindow.trim().length).toBeGreaterThan(0);
    }
  });

  it('formats connected, auth_rejected, missing_api_key, and http_error in uk, he, and en', () => {
    const uk = getUiStrings('uk');
    expect(
      formatConnectionTestResult(
        {
          ok: true,
          providerLabel: 'OpenAI-Compatible',
          latencyMs: 556,
          message: 'Endpoint reachable and authorized.',
          code: 'connected',
        },
        uk,
      ),
    ).toBe(`${uk.connSuccess} (556 ${uk.msUnit})`);

    expect(
      formatConnectionTestResult(
        {
          ok: false,
          providerLabel: 'OpenAI-Compatible',
          latencyMs: 120,
          message: 'API key was rejected (HTTP 401).',
          code: 'auth_rejected',
          httpStatus: 401,
        },
        uk,
      ),
    ).toBe(`${uk.connAuthRejected} (HTTP 401) (120 ${uk.msUnit})`);

    const he = getUiStrings('he');
    expect(
      formatConnectionTestResult(
        {
          ok: false,
          providerLabel: 'Google Gemini AI',
          message: 'Enter a Google Gemini API key first.',
          code: 'missing_api_key',
        },
        he,
      ),
    ).toBe(he.connMissingKey);

    const en = getUiStrings('en');
    expect(
      formatConnectionTestResult(
        {
          ok: false,
          providerLabel: 'OpenAI-Compatible',
          latencyMs: 88,
          message: 'Endpoint returned HTTP 502.',
          code: 'http_error',
          httpStatus: 502,
        },
        en,
      ),
    ).toBe('Endpoint returned HTTP 502. (88 ms)');
  });

  it('resolves Hebrew and Arabic script presentation metadata for clean OS font selection', () => {
    expect(resolveTextPresentation('he-IL', 'שלום עולם')).toEqual({ dir: 'rtl', lang: 'he-IL' });
    expect(resolveTextPresentation('auto', 'הצללה עקיפה')).toEqual({ dir: 'rtl', lang: 'he' });
    expect(resolveTextPresentation('ar', 'مرحبا')).toEqual({ dir: 'rtl', lang: 'ar' });
    expect(resolveTextPresentation('en-US', 'Hello world')).toEqual({ dir: 'ltr', lang: 'en-US' });
    expect(resolveTextPresentation('auto', 'Hello world')).toEqual({ dir: 'ltr', lang: undefined });
  });

  it('includes Amharic across UI languages, check languages, translate languages, and LTR presentation', () => {
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'am' && o.nativeLabel === 'አማርኛ')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'am-ET')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'am')).toBe(true);

    const am = getUiStrings('am');
    expect(am.settingsTitle).toContain('Grammeron');
    expect(am.guideTitle.length).toBeGreaterThan(0);
    expect(am.speechSpeed).toBe('የንባብ ፍጥነት');
    expect(resolveTextPresentation('am-ET', 'ሰላም ዓለም')).toEqual({ dir: 'ltr', lang: 'am-ET' });
    expect(resolveTextPresentation('auto', 'ሰላም ዓለም')).toEqual({ dir: 'ltr', lang: 'am' });
  });

  it('includes Nepali across UI languages, check languages, translate languages, and LTR presentation', () => {
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'ne' && o.nativeLabel === 'नेपाली')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'ne-NP')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'ne')).toBe(true);

    const ne = getUiStrings('ne');
    expect(ne.settingsTitle).toContain('Grammeron');
    expect(ne.guideTitle.length).toBeGreaterThan(0);
    expect(ne.speechSpeed).toBe('पढ्ने गति');
    expect(resolveTextPresentation('ne-NP', 'नमस्ते नेपाल')).toEqual({
      dir: 'ltr',
      lang: 'ne-NP',
    });
    expect(resolveTextPresentation('auto', 'नमस्ते नेपाल')).toEqual({ dir: 'ltr', lang: 'ne' });
  });

  it('keeps UI_LANGUAGE_OPTIONS in parity with TRANSLATE_LANGUAGES and supports Korean', () => {
    const uiCodes = new Set(UI_LANGUAGE_OPTIONS.map((o) => o.code));
    const translateNonAuto = TRANSLATE_LANGUAGES.filter((l) => l.code !== 'auto').map((l) =>
      l.code.split('-')[0].toLowerCase(),
    );
    for (const code of translateNonAuto) {
      expect(uiCodes.has(code as (typeof UI_LANGUAGE_OPTIONS)[number]['code'])).toBe(true);
    }

    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'ko' && o.nativeLabel === '한국어')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'ko-KR')).toBe(true);
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'ar')).toBe(true);
    expect(getUiStrings('ko').speechSpeed).toBe('읽기 속도');
    expect(resolveTextPresentation('auto', '안녕하세요')).toEqual({ dir: 'ltr', lang: 'ko' });
  });

  it('includes Sinhala and Tamil across UI languages, check languages, translate languages, and LTR presentation', () => {
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'si' && o.nativeLabel === 'සිංහල')).toBe(
      true,
    );
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'ta' && o.nativeLabel === 'தமிழ்')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'si-LK')).toBe(true);
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'ta-IN')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'si')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'ta')).toBe(true);

    expect(getUiStrings('si').speechSpeed).toBe('කියවීමේ වේගය');
    expect(getUiStrings('ta').speechSpeed).toBe('வாசிப்பு வேகம்');
    expect(resolveTextPresentation('si-LK', 'ආයුබෝවන්')).toEqual({ dir: 'ltr', lang: 'si-LK' });
    expect(resolveTextPresentation('auto', 'ආයුබෝවන්')).toEqual({ dir: 'ltr', lang: 'si' });
    expect(resolveTextPresentation('ta-IN', 'வணக்கம்')).toEqual({ dir: 'ltr', lang: 'ta-IN' });
    expect(resolveTextPresentation('auto', 'வணக்கம்')).toEqual({ dir: 'ltr', lang: 'ta' });
  });

  it('includes Filipino across UI languages, check languages, translate languages, and LTR presentation', () => {
    expect(UI_LANGUAGE_OPTIONS.some((o) => o.code === 'fil' && o.nativeLabel === 'Filipino')).toBe(
      true,
    );
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'fil-PH')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'fil')).toBe(true);

    expect(getUiStrings('fil').speechSpeed).toBe('Bilis ng pagbabasa');
    expect(resolveTextPresentation('fil-PH', 'Kumusta mundo')).toEqual({
      dir: 'ltr',
      lang: 'fil-PH',
    });
  });

  it('includes Vietnamese across UI languages, check languages, translate languages, and LTR presentation', () => {
    expect(
      UI_LANGUAGE_OPTIONS.some((o) => o.code === 'vi' && o.nativeLabel === 'Tiếng Việt'),
    ).toBe(true);
    expect(DEFAULT_CHECK_LANGUAGES.some((l) => l.code === 'vi-VN')).toBe(true);
    expect(TRANSLATE_LANGUAGES.some((l) => l.code === 'vi')).toBe(true);

    expect(getUiStrings('vi').speechSpeed).toBe('Tốc độ đọc');
    expect(resolveTextPresentation('vi-VN', 'Xin chào Việt Nam')).toEqual({
      dir: 'ltr',
      lang: 'vi-VN',
    });
  });

  it('provides localized speechSpeed labels across all UI languages', () => {
    for (const option of UI_LANGUAGE_OPTIONS) {
      const strings = getUiStrings(option.code);
      expect(strings.speechSpeed.trim().length).toBeGreaterThan(0);
      expect(strings.guideStep1Items.length).toBeGreaterThanOrEqual(5);
      expect(strings.guideStep1Items[1]).toContain('0.5×');
      expect(strings.guideStep2Items[2]).toContain('0.5×');
    }
    expect(getUiStrings('he').speechSpeed).toBe('מהירות הקראה');
  });
});
