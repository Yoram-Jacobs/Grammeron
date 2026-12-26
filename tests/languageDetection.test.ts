import { describe, expect, it } from 'vitest';
import {
  detectLanguageBetween,
  normalizeTranslateCode,
  resolveLiveConversationDirection,
} from '../src/shared/languageDetection';

describe('languageDetection', () => {
  it('normalizes BCP-47 and legacy Android language codes', () => {
    expect(normalizeTranslateCode('he-IL')).toBe('he');
    expect(normalizeTranslateCode('iw-IL')).toBe('he');
    expect(normalizeTranslateCode('iw')).toBe('he');
    expect(normalizeTranslateCode('en-US')).toBe('en');
    expect(normalizeTranslateCode('zh-TW')).toBe('zh-CN');
    expect(normalizeTranslateCode('tl-PH')).toBe('fil');
  });

  it('detects distinct non-Latin scripts accurately against English and each other', () => {
    expect(detectLanguageBetween('does the translation switchs languages?', ['he', 'en'])).toBe('en');
    expect(detectLanguageBetween('שלום מה שלומך היום', ['he', 'en'])).toBe('he');
    expect(detectLanguageBetween('नमस्ते तपाईलाई कस्तो छ', ['he', 'ne'])).toBe('ne');
    expect(detectLanguageBetween('مرحبا كيف حالك اليوم', ['ar', 'en'])).toBe('ar');
    expect(detectLanguageBetween('ሰላም እንዴት ነህ', ['am', 'en'])).toBe('am');
    expect(detectLanguageBetween('안녕하세요 오늘 어때요', ['ko', 'en'])).toBe('ko');
    expect(detectLanguageBetween('வணக்கம் எப்படி இருக்கிறீர்கள்', ['ta', 'en'])).toBe('ta');
    expect(detectLanguageBetween('ආයුබෝවන් කොහොමද', ['si', 'en'])).toBe('si');
    expect(detectLanguageBetween('こんにちは お元気ですか', ['ja', 'zh-CN'])).toBe('ja');
    expect(detectLanguageBetween('你好 你今天怎么样', ['ja', 'zh-CN'])).toBe('zh-CN');
  });

  it('distinguishes same-script pairs (Latin and Cyrillic) via diacritics/stopwords and STT hints', () => {
    expect(detectLanguageBetween('Hola, ¿cómo estás? Quiero hablar contigo', ['en', 'es'])).toBe('es');
    expect(detectLanguageBetween('This is a test sentence for switching languages', ['en', 'es'])).toBe('en');
    expect(detectLanguageBetween('Bonjour, comment allez-vous aujourd hui', ['fr', 'de'])).toBe('fr');
    expect(detectLanguageBetween('Xin chào bạn khỏe không', ['vi', 'en'])).toBe('vi');
    expect(detectLanguageBetween('Що це таке і як це працює', ['ru', 'uk'])).toBe('uk');
    expect(detectLanguageBetween('Что это такое и как это работает', ['ru', 'uk'])).toBe('ru');

    // Ambiguous single word uses STT detected language fallback when available
    expect(detectLanguageBetween('radio', ['en', 'es'], 'es-ES')).toBe('es');
  });

  it('automatically flips translation direction in Live Conversation when target language is spoken', () => {
    const turn1 = resolveLiveConversationDirection({
      spokenText: 'does the translation switchs languages?',
      sourceLang: 'he',
      targetLang: 'en',
    });
    expect(turn1).toEqual({
      sourceLang: 'en',
      targetLang: 'he',
      switched: true,
      detectedLang: 'en',
      nextLastPeerLang: null,
    });

    const turn2 = resolveLiveConversationDirection({
      spokenText: 'שלום, האם התרגום מחליף שפות?',
      sourceLang: turn1.sourceLang,
      targetLang: turn1.targetLang,
    });
    expect(turn2).toEqual({
      sourceLang: 'he',
      targetLang: 'en',
      switched: true,
      detectedLang: 'he',
      nextLastPeerLang: null,
    });
  });

  it('supports bilingual turn-taking when sourceLang starts on auto-detect', () => {
    const turn1 = resolveLiveConversationDirection({
      spokenText: 'Where is the train station?',
      sourceLang: 'auto',
      targetLang: 'he',
      lastPeerLang: null,
    });
    expect(turn1.switched).toBe(false);
    expect(turn1.detectedLang).toBe('en');
    expect(turn1.nextLastPeerLang).toBe('en');

    const turn2 = resolveLiveConversationDirection({
      spokenText: 'תחנת הרכבת נמצאת ישר קדימה',
      sourceLang: turn1.sourceLang,
      targetLang: turn1.targetLang,
      lastPeerLang: turn1.nextLastPeerLang,
    });
    expect(turn2).toEqual({
      sourceLang: 'he',
      targetLang: 'en',
      switched: true,
      detectedLang: 'he',
      nextLastPeerLang: null,
    });
  });
});
