import { describe, expect, it } from 'vitest';
import {
  MAX_TEXT_LENGTH,
  sanitizeSettings,
  validateCheckTextRequest,
  validateCopyText,
  validateExternalOpenUrl,
  validateHttpUrl,
  validateTestTarget,
  validateTranscribeAudioRequest,
  validateTranslateRequest,
} from '../electron/ipcValidation';
import { DEFAULT_SETTINGS } from '../src/shared/types';

describe('ipcValidation', () => {
  it('allows http and https URLs and strips trailing slashes', () => {
    expect(validateHttpUrl('https://api.example.com/v1/')).toEqual({
      valid: true,
      normalized: 'https://api.example.com/v1',
    });
    expect(validateHttpUrl('http://127.0.0.1:8080/')).toEqual({
      valid: true,
      normalized: 'http://127.0.0.1:8080',
    });
  });

  it('rejects empty, malformed, and non-HTTP(S) URLs', () => {
    expect(validateHttpUrl('   ').valid).toBe(false);
    expect(validateHttpUrl('not-a-url').valid).toBe(false);
    expect(validateHttpUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateHttpUrl('file:///etc/passwd').valid).toBe(false);
  });

  it('sanitizes invalid provider IDs and falls back to defaults', () => {
    const sanitized = sanitizeSettings({
      checkProvider: 'malicious-provider',
      translateProvider: 'unknown',
      deepLMode: 'enterprise',
      editorFontSize: 'huge',
      offlineOnly: 1,
    });

    expect(sanitized.checkProvider).toBe(DEFAULT_SETTINGS.checkProvider);
    expect(sanitized.translateProvider).toBe(DEFAULT_SETTINGS.translateProvider);
    expect(sanitized.deepLMode).toBe('free');
    expect(sanitized.editorFontSize).toBe('medium');
    expect(sanitized.offlineOnly).toBe(true);
  });

  it('validates check text requests and rejects oversized payloads', () => {
    expect(validateCheckTextRequest(null).ok).toBe(false);
    expect(validateCheckTextRequest({ text: 123, language: 'en-US' }).ok).toBe(false);
    expect(validateCheckTextRequest({ text: 'hello', language: '   ' }).ok).toBe(false);

    const oversized = 'a'.repeat(MAX_TEXT_LENGTH + 1);
    const tooLong = validateCheckTextRequest({ text: oversized, language: 'en-US' });
    expect(tooLong.ok).toBe(false);

    const valid = validateCheckTextRequest({ text: 'Hello world', language: ' en-US ' });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.language).toBe('en-US');
    }
  });

  it('validates translate requests', () => {
    expect(validateTranslateRequest({ text: 'hi', sourceLang: '', targetLang: 'es' }).ok).toBe(false);
    expect(validateTranslateRequest({ text: 'hi', sourceLang: 'en', targetLang: '' }).ok).toBe(false);

    const valid = validateTranslateRequest({
      text: 'Hello',
      sourceLang: 'en',
      targetLang: 'he',
    });
    expect(valid.ok).toBe(true);
  });

  it('validates external URLs, copy text, test targets, and transcribe payloads', () => {
    expect(validateExternalOpenUrl('https://openrouter.ai/keys')).toBe('https://openrouter.ai/keys');
    expect(validateExternalOpenUrl('http://openrouter.ai/keys')).toBeNull();
    expect(validateExternalOpenUrl('https://evil.example.com')).toBeNull();

    expect(validateCopyText('hello')).toBe('hello');
    expect(validateCopyText('')).toBeNull();
    expect(validateCopyText(123)).toBeNull();

    expect(validateTestTarget('check')).toBe(true);
    expect(validateTestTarget('translate')).toBe(true);
    expect(validateTestTarget('other')).toBe(false);

    expect(validateTranscribeAudioRequest(null).ok).toBe(false);
    const audio = validateTranscribeAudioRequest({
      audioBase64: 'YWJj',
      pcm16k: [0.1, Number.NaN, 0.2],
      language: 'en',
    });
    expect(audio.ok).toBe(true);
    if (audio.ok) {
      expect(audio.value.pcm16k).toEqual([0.1, 0.2]);
      expect(audio.value.mimeType).toBe('audio/webm');
    }
  });
});
