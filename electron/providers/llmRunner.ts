import { getLanguageName, TRANSLATE_LANGUAGES, validateTranslationLanguages } from '../../src/shared/languages';
import type {
  CheckIssue,
  CheckMode,
  CheckProviderId,
  CheckTextResponse,
  IssueCategory,
  ProviderError,
  TranslateProviderId,
  TranslateResponse,
} from '../../src/shared/types';
import { createLinkedAbortController, splitTextIntoSemanticChunks } from './textChunker';

export const SEMANTIC_PROOFREAD_SYSTEM_PROMPT =
  'You are an expert multilingual proofreading and writing-coach engine. Read the ENTIRE paragraph and document to understand the full meaning, context, and authorial intent before suggesting any change. ' +
  'NEVER flag valid words or suggest corrections that change the sentence\'s intended meaning. ' +
  'Support English, Hebrew, and other languages naturally. ' +
  'Classify each issue into one of: ' +
  '"spelling" (only genuine typos or misspellings in context), ' +
  '"grammar" (grammar, agreement, tense, or article errors), ' +
  '"punctuation" (punctuation or spacing errors), ' +
  '"style" (wording/clarity improvements that preserve intent), or ' +
  '"synonym" (optional better or less repetitive synonyms that preserve exact meaning and grammar in context; NEVER break fixed expressions or collocations such as "thank you very much", "very well", or "good morning", and never suggest ungrammatical combinations like "highly much" or "extremely much"). ' +
  'Return strictly valid JSON of the form {"issues":[{"category":"spelling|grammar|punctuation|style|synonym","original":"exact substring from text","replacements":["replacement1"],"message":"brief explanation"}]}. ' +
  'Copy "original" verbatim from the input text. Skip issues where the original text is already correct. If there are no issues, return {"issues":[]}.';

export const IMPROVE_PHRASING_SYSTEM_PROMPT =
  'You are an expert multilingual writing editor and style coach. The draft has already passed error checking, and the user explicitly requested phrasing improvements. ' +
  'Read the ENTIRE paragraph and document to preserve the author\'s exact meaning, intent, list formatting, and language while elevating wording, clarity, fluency, conciseness, and natural idiomatic flow. ' +
  'Return strictly valid JSON of the form {"issues":[{"category":"style|synonym","original":"exact substring from text","replacements":["improved phrasing 1","improved phrasing 2"],"message":"brief explanation of how this improves clarity, tone, or natural flow"}]}. ' +
  'Prefer improving full phrases or clauses so replacements sound natural when substituted verbatim (and still flag any remaining grammar/spelling mistake if found). ' +
  'Copy "original" verbatim from the input text and provide 1-3 concrete, ready-to-apply replacements. Only return {"issues":[]} if the writing is already crisp, idiomatic, and publication-grade.';

export const TRANSLATE_SYSTEM_PROMPT =
  'You are a faithful translator. Translate the user text accurately while preserving meaning, tone, and line breaks. Use strictly the script and orthography natural to the target language (preserving untranslatable code identifiers, URLs, or proper nouns as-is). Output only the translated text with no extra commentary.';

export type LlmTransportResult =
  | { ok: true; text: string }
  | {
      ok: false;
      kind: 'http' | 'malformed' | 'network';
      status?: number;
      rawMessage?: string;
      error?: unknown;
    };

export type LlmTransport = (args: {
  systemPrompt: string;
  userPrompt: string;
  signal: AbortSignal;
}) => Promise<LlmTransportResult>;

interface RawAiIssue {
  category?: unknown;
  original?: unknown;
  replacements?: unknown;
  message?: unknown;
}

const NEGATION_PAIRS: Record<string, Set<string>> = {
  dont: new Set(['do']),
  "don't": new Set(['do']),
  doesnt: new Set(['does']),
  "doesn't": new Set(['does']),
  didnt: new Set(['did']),
  "didn't": new Set(['did']),
  wont: new Set(['will']),
  "won't": new Set(['will']),
  cant: new Set(['can']),
  "can't": new Set(['can']),
  isnt: new Set(['is']),
  "isn't": new Set(['is']),
  arent: new Set(['are']),
  "aren't": new Set(['are']),
  wasnt: new Set(['was']),
  "wasn't": new Set(['was']),
  werent: new Set(['were']),
  "weren't": new Set(['were']),
};

function normalizeCategory(raw: unknown): IssueCategory {
  if (
    raw === 'spelling' ||
    raw === 'grammar' ||
    raw === 'punctuation' ||
    raw === 'style' ||
    raw === 'synonym'
  ) {
    return raw;
  }
  return 'grammar';
}

export function parseAiIssuesContent(
  content: string,
  sourceText: string,
  meta: { idPrefix: string; ruleId: string; ruleDescription: string },
): { ok: true; issues: CheckIssue[] } | { ok: false; message: string } {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*/);
  if (!jsonMatch) {
    return { ok: false, message: 'Model response did not contain a JSON object.' };
  }

  let candidate = jsonMatch[0];
  const lastBrace = candidate.lastIndexOf('}');
  if (lastBrace !== -1 && candidate.includes(']')) {
    const afterBracket = candidate.slice(candidate.lastIndexOf(']'));
    if (!afterBracket.includes('}')) {
      candidate = `${candidate.slice(0, candidate.lastIndexOf(']') + 1)}}`;
    } else {
      candidate = candidate.slice(0, lastBrace + 1);
    }
  } else if (candidate.includes(']')) {
    candidate = `${candidate.slice(0, candidate.lastIndexOf(']') + 1)}}`;
  }

  let parsedIssuesObj: { issues?: unknown } | null = null;
  const attempts = [candidate];
  if (!candidate.endsWith(']}')) {
    attempts.push(`${candidate.replace(/,+$/, '')}]}`);
  }
  if (candidate.endsWith('}') && !candidate.endsWith(']}')) {
    attempts.push(`${candidate.slice(0, -1)}]}`);
  }
  if (candidate.endsWith(']')) {
    attempts.push(`${candidate}}`);
  }

  for (const attempt of attempts) {
    try {
      const obj = JSON.parse(attempt) as { issues?: unknown };
      if (obj && Array.isArray(obj.issues)) {
        parsedIssuesObj = obj;
        break;
      }
    } catch {
      // Try next repair strategy.
    }
  }

  if (!parsedIssuesObj) {
    const objectMatches =
      candidate.match(/\{[^{}]*"original"\s*:\s*"(?:[^"\\]|\\.)*"[^{}]*\}/g) ?? [];
    const recovered: RawAiIssue[] = [];
    for (const rawObj of objectMatches) {
      try {
        recovered.push(JSON.parse(rawObj) as RawAiIssue);
      } catch {
        // Ignore unparseable fragment.
      }
    }
    if (recovered.length > 0) {
      parsedIssuesObj = { issues: recovered };
    }
  }

  if (!parsedIssuesObj) {
    return { ok: false, message: 'Could not parse JSON suggestions from model output.' };
  }

  if (!Array.isArray(parsedIssuesObj.issues)) {
    return { ok: false, message: 'Model JSON lacked an "issues" array.' };
  }

  const issues: CheckIssue[] = [];
  const usedRanges: Array<[number, number]> = [];
  let seq = 1;

  for (const rawItem of parsedIssuesObj.issues as RawAiIssue[]) {
    if (typeof rawItem?.original !== 'string' || !rawItem.original) continue;
    let searchFrom = 0;
    let matchedOffset = -1;
    while (searchFrom <= sourceText.length) {
      const idx = sourceText.indexOf(rawItem.original, searchFrom);
      if (idx === -1) break;
      const end = idx + rawItem.original.length;
      const overlaps = usedRanges.some(([uStart, uEnd]) => idx < uEnd && uStart < end);
      if (!overlaps) {
        matchedOffset = idx;
        usedRanges.push([idx, end]);
        break;
      }
      searchFrom = idx + 1;
    }
    if (matchedOffset === -1) continue;

    const rawReps = Array.isArray(rawItem.replacements)
      ? rawItem.replacements
      : typeof rawItem.replacements === 'string'
        ? [rawItem.replacements]
        : [];
    const blockedPol = NEGATION_PAIRS[rawItem.original.trim().toLowerCase()];
    const replacements = rawReps
      .filter(
        (r): r is string =>
          typeof r === 'string' &&
          r !== rawItem.original &&
          !(blockedPol && blockedPol.has(r.trim().toLowerCase())),
      )
      .slice(0, 5);
    if (replacements.length === 0) continue;

    const category = normalizeCategory(rawItem.category);
    if (category === 'synonym' && rawItem.original.trim().toLowerCase() === 'very') {
      const trailing = sourceText.slice(matchedOffset + rawItem.original.length);
      if (/^\s+(?:much|well)\b/i.test(trailing)) {
        continue;
      }
    }

    const message =
      typeof rawItem.message === 'string' && rawItem.message.trim()
        ? rawItem.message.trim()
        : 'Suggested revision.';

    issues.push({
      id: `${meta.idPrefix}-${seq++}-${matchedOffset}`,
      category,
      ruleId: meta.ruleId,
      ruleDescription: meta.ruleDescription,
      message,
      offset: matchedOffset,
      length: rawItem.original.length,
      originalText: rawItem.original,
      replacements,
      status: 'open',
    });
  }

  issues.sort((a, b) => a.offset - b.offset);
  return { ok: true, issues };
}

function mapTransportFailureToError(
  failure: Extract<LlmTransportResult, { ok: false }>,
  providerLabel: string,
  notFoundHint?: string,
): ProviderError {
  if (failure.kind === 'http') {
    const status = failure.status ?? 500;
    if (status === 401 || status === 403) {
      return {
        code: 'auth_error',
        message: `Authentication failed with ${providerLabel}.`,
        actionHint: 'Verify your API key and permissions in Settings.',
      };
    }
    if (status === 429) {
      return {
        code: 'rate_limited',
        message: `${providerLabel} rate limit or quota exceeded.`,
        actionHint: 'Wait a moment and retry.',
      };
    }
    if (status === 404 && notFoundHint) {
      return {
        code: 'not_configured',
        message: `${providerLabel} returned HTTP 404 (model or endpoint not found).`,
        actionHint: notFoundHint,
      };
    }
    return {
      code: 'provider_error',
      message: `${providerLabel} returned HTTP ${status}${
        failure.rawMessage ? `: ${failure.rawMessage.slice(0, 180)}` : ''
      }.`,
    };
  }

  if (failure.kind === 'malformed') {
    return {
      code: 'malformed_response',
      message: failure.rawMessage ?? `${providerLabel} returned malformed JSON.`,
    };
  }

  const err = failure.error;
  const isAbort = err instanceof Error && err.name === 'AbortError';
  return {
    code: 'network_error',
    message: isAbort
      ? `The request to ${providerLabel} timed out.`
      : `Could not reach ${providerLabel}: ${err instanceof Error ? err.message : 'Network error'}`,
  };
}

export interface LlmProofreadConfig {
  providerId: CheckProviderId;
  providerLabel: string;
  isExternal: boolean;
  text: string;
  language: string;
  mode?: CheckMode;
  maxChunkChars: number;
  timeoutMs: number;
  idPrefix: string;
  ruleId: string;
  ruleDescription: string;
  notFoundHint?: string;
  signal?: AbortSignal;
  transport: LlmTransport;
}

export async function runLlmProofread(config: LlmProofreadConfig): Promise<CheckTextResponse> {
  if (!config.text.trim()) {
    return {
      ok: false,
      providerId: config.providerId,
      providerLabel: config.providerLabel,
      isExternal: config.isExternal,
      issues: [],
      error: {
        code: 'empty_text',
        message: 'Enter or paste some text before checking.',
      },
    };
  }

  const isPhrasingMode = config.mode === 'improve-phrasing';
  const systemPrompt = isPhrasingMode
    ? IMPROVE_PHRASING_SYSTEM_PROMPT
    : SEMANTIC_PROOFREAD_SYSTEM_PROMPT;
  const chunks = splitTextIntoSemanticChunks(config.text, config.maxChunkChars);
  const allIssues: CheckIssue[] = [];

  for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx += 1) {
    const chunk = chunks[chunkIdx];
    if (!chunk.text.trim()) continue;
    if (config.signal?.aborted) break;

    const modeHint = isPhrasingMode
      ? '\nTask: Suggest concrete phrasing, clarity, conciseness, and flow improvements ("style" / "synonym").'
      : '';
    const userPrompt =
      config.language && config.language !== 'auto'
        ? `Language: ${config.language}${modeHint}\n\nText:\n${chunk.text}`
        : `Detect language automatically.${modeHint}\n\nText:\n${chunk.text}`;

    const linked = createLinkedAbortController(config.timeoutMs, config.signal);
    try {
      const result = await config.transport({
        systemPrompt,
        userPrompt,
        signal: linked.signal,
      });

      if (!result.ok) {
        if (result.kind === 'network' && !config.signal?.aborted && allIssues.length > 0) {
          return {
            ok: true,
            providerId: config.providerId,
            providerLabel: config.providerLabel,
            isExternal: config.isExternal,
            issues: allIssues,
            warnings: ['Later sections timed out or failed; showing partial AI results.'],
          };
        }
        return {
          ok: false,
          providerId: config.providerId,
          providerLabel: config.providerLabel,
          isExternal: config.isExternal,
          issues: [],
          error: mapTransportFailureToError(result, config.providerLabel, config.notFoundHint),
        };
      }

      const parsed = parseAiIssuesContent(result.text, chunk.text, {
        idPrefix: chunks.length > 1 ? `${config.idPrefix}-c${chunkIdx + 1}` : config.idPrefix,
        ruleId: config.ruleId,
        ruleDescription: config.ruleDescription,
      });
      if (!parsed.ok) {
        if (allIssues.length > 0) {
          return {
            ok: true,
            providerId: config.providerId,
            providerLabel: config.providerLabel,
            isExternal: config.isExternal,
            issues: allIssues,
            warnings: ['Some later sections returned unparseable output; showing partial AI results.'],
          };
        }
        return {
          ok: false,
          providerId: config.providerId,
          providerLabel: config.providerLabel,
          isExternal: config.isExternal,
          issues: [],
          error: {
            code: 'malformed_response',
            message: parsed.message,
          },
        };
      }

      for (const issue of parsed.issues) {
        allIssues.push({
          ...issue,
          offset: issue.offset + chunk.baseOffset,
        });
      }
    } finally {
      linked.dispose();
    }
  }

  allIssues.sort((a, b) => a.offset - b.offset);
  return {
    ok: true,
    providerId: config.providerId,
    providerLabel: config.providerLabel,
    isExternal: config.isExternal,
    issues: allIssues,
  };
}

export interface LlmTranslateConfig {
  providerId: TranslateProviderId;
  providerLabel: string;
  isExternal: boolean;
  text: string;
  sourceLang: string;
  targetLang: string;
  maxChunkChars: number;
  timeoutMs: number;
  notFoundHint?: string;
  transport: LlmTransport;
}

const TRANSLATE_SCRIPT_HINTS: Record<string, { scriptName: string; scriptRegex: RegExp }> = {
  he: { scriptName: 'Hebrew script', scriptRegex: /[\u0590-\u05FF]/ },
  ar: { scriptName: 'Arabic script', scriptRegex: /[\u0600-\u06FF]/ },
  ne: { scriptName: 'Devanagari script', scriptRegex: /[\u0900-\u097F]/ },
  si: { scriptName: 'Sinhala script', scriptRegex: /[\u0D80-\u0DFF]/ },
  ta: { scriptName: 'Tamil script', scriptRegex: /[\u0B80-\u0BFF]/ },
  am: { scriptName: "Ethiopic (Ge'ez) script", scriptRegex: /[\u1200-\u137F]/ },
  th: { scriptName: 'Thai script', scriptRegex: /[\u0E00-\u0E7F]/ },
  ko: {
    scriptName: 'Korean Hangul script',
    scriptRegex: /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/,
  },
  ja: { scriptName: 'Japanese script', scriptRegex: /[\u3040-\u30FF\u4E00-\u9FFF]/ },
  'zh-cn': { scriptName: 'Simplified Chinese characters', scriptRegex: /[\u4E00-\u9FFF]/ },
  ru: { scriptName: 'Cyrillic script', scriptRegex: /[\u0400-\u04FF]/ },
  uk: { scriptName: 'Cyrillic script', scriptRegex: /[\u0400-\u04FF]/ },
};

function getTargetScriptHint(code: string): { scriptName: string; scriptRegex: RegExp } | undefined {
  const lower = code.trim().toLowerCase();
  return TRANSLATE_SCRIPT_HINTS[lower] ?? TRANSLATE_SCRIPT_HINTS[lower.split('-')[0]];
}

function getCleanTranslateLanguageName(code: string): string {
  const rawName = getLanguageName(code, TRANSLATE_LANGUAGES);
  // Strip mixed-script native parentheticals like "Nepali (नेपाली)" -> "Nepali"
  // while keeping Latin qualifiers such as "Chinese (Simplified)".
  return rawName.replace(/\s*\([^)]*[^\x00-\x7F][^)]*\)\s*$/, '').trim();
}

function stripSourceDelimiterTags(text: string): string {
  return text
    .replace(/^\s*<source_text>\s*/i, '')
    .replace(/\s*<\/source_text>\s*$/i, '')
    .trim();
}

function isUntranslatedOutput(
  sourceChunk: string,
  translated: string,
  sourceLang: string,
  targetLang: string,
): boolean {
  const normalizedSourceLang = sourceLang.trim().toLowerCase();
  const normalizedTargetLang = targetLang.trim().toLowerCase();
  if (normalizedSourceLang === normalizedTargetLang) {
    return false;
  }

  const sourceNoUrls = sourceChunk.replace(/https?:\/\/\S+/gi, ' ').trim();
  const translatedNoUrls = translated.replace(/https?:\/\/\S+/gi, ' ').trim();
  const sourceWords = sourceNoUrls.match(/\p{L}{2,}/gu) ?? [];
  if (sourceWords.length === 0) {
    return false;
  }

  const targetHint = getTargetScriptHint(targetLang);
  const normalizedSource = sourceChunk.replace(/\s+/g, ' ').trim();
  const normalizedTranslated = translated.replace(/\s+/g, ' ').trim();
  const exactEcho = normalizedSource === normalizedTranslated;

  if (exactEcho) {
    if (sourceWords.length >= 2) {
      return true;
    }
    if (targetHint && !targetHint.scriptRegex.test(translatedNoUrls)) {
      return true;
    }
  }

  if (
    targetHint &&
    !targetHint.scriptRegex.test(sourceNoUrls) &&
    !targetHint.scriptRegex.test(translatedNoUrls)
  ) {
    const hasNonAsciiSource = /[^\x00-\x7F]/.test(sourceNoUrls);
    if (hasNonAsciiSource || sourceWords.length >= 4) {
      return true;
    }
  }

  return false;
}

export async function runLlmTranslate(config: LlmTranslateConfig): Promise<TranslateResponse> {
  if (!config.text.trim()) {
    return {
      ok: false,
      providerId: config.providerId,
      providerLabel: config.providerLabel,
      isExternal: config.isExternal,
      sourceLang: config.sourceLang,
      targetLang: config.targetLang,
      error: {
        code: 'empty_text',
        message: 'Enter or provide source text before translating.',
      },
    };
  }

  const langCheck = validateTranslationLanguages(
    config.providerId,
    config.sourceLang,
    config.targetLang,
  );
  if (!langCheck.valid) {
    return {
      ok: false,
      providerId: config.providerId,
      providerLabel: config.providerLabel,
      isExternal: config.isExternal,
      sourceLang: config.sourceLang,
      targetLang: config.targetLang,
      error: {
        code: 'unsupported_language',
        message: langCheck.reason ?? 'Unsupported language pair.',
      },
    };
  }

  const cleanSourceName =
    config.sourceLang === 'auto'
      ? 'auto-detected language'
      : `${getCleanTranslateLanguageName(config.sourceLang)} (ISO: ${config.sourceLang})`;
  const cleanTargetName = getCleanTranslateLanguageName(config.targetLang);
  const targetScriptHint = getTargetScriptHint(config.targetLang);
  const targetDesc = targetScriptHint
    ? `${cleanTargetName} using ${targetScriptHint.scriptName} (ISO: ${config.targetLang})`
    : `${cleanTargetName} (ISO: ${config.targetLang})`;

  const chunks = splitTextIntoSemanticChunks(config.text, config.maxChunkChars);
  const translatedChunks: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!chunk.text.trim()) {
      translatedChunks.push(chunk.text);
      continue;
    }

    const baseUserPrompt =
      `Translate the text inside <source_text> from ${cleanSourceName} into ${targetDesc}. ` +
      'Do not repeat the source text unmodified or add commentary. Output only the translated text:\n\n' +
      `<source_text>\n${chunk.text}\n</source_text>`;

    const linked = createLinkedAbortController(config.timeoutMs);
    try {
      let result = await config.transport({
        systemPrompt: TRANSLATE_SYSTEM_PROMPT,
        userPrompt: baseUserPrompt,
        signal: linked.signal,
      });

      if (!result.ok) {
        return {
          ok: false,
          providerId: config.providerId,
          providerLabel: config.providerLabel,
          isExternal: config.isExternal,
          sourceLang: config.sourceLang,
          targetLang: config.targetLang,
          error: mapTransportFailureToError(result, config.providerLabel, config.notFoundHint),
        };
      }

      let candidate = stripSourceDelimiterTags(result.text);
      if (!candidate) {
        return {
          ok: false,
          providerId: config.providerId,
          providerLabel: config.providerLabel,
          isExternal: config.isExternal,
          sourceLang: config.sourceLang,
          targetLang: config.targetLang,
          error: {
            code: 'malformed_response',
            message: `${config.providerLabel} returned an empty translation.`,
          },
        };
      }

      if (isUntranslatedOutput(chunk.text, candidate, config.sourceLang, config.targetLang)) {
        const retryPrompt =
          `CRITICAL: Your previous output stayed in the source language instead of translating into ${targetDesc}. ` +
          `Translate EVERY sentence below from ${cleanSourceName} into ${cleanTargetName}` +
          (targetScriptHint ? ` written in ${targetScriptHint.scriptName}` : '') +
          '. Never echo or copy source-language words back unless they are URLs or brand identifiers. ' +
          'Output ONLY the translation:\n\n' +
          `<source_text>\n${chunk.text}\n</source_text>`;

        result = await config.transport({
          systemPrompt: TRANSLATE_SYSTEM_PROMPT,
          userPrompt: retryPrompt,
          signal: linked.signal,
        });

        if (!result.ok) {
          return {
            ok: false,
            providerId: config.providerId,
            providerLabel: config.providerLabel,
            isExternal: config.isExternal,
            sourceLang: config.sourceLang,
            targetLang: config.targetLang,
            error: mapTransportFailureToError(result, config.providerLabel, config.notFoundHint),
          };
        }

        candidate = stripSourceDelimiterTags(result.text);
        if (
          !candidate ||
          isUntranslatedOutput(chunk.text, candidate, config.sourceLang, config.targetLang)
        ) {
          return {
            ok: false,
            providerId: config.providerId,
            providerLabel: config.providerLabel,
            isExternal: config.isExternal,
            sourceLang: config.sourceLang,
            targetLang: config.targetLang,
            error: {
              code: 'malformed_response',
              message: `${config.providerLabel} returned untranslated text instead of ${cleanTargetName}. Try again or choose another translation model or provider in Settings.`,
            },
          };
        }
      }

      const trailingSeparator =
        i < chunks.length - 1 ? (chunk.text.match(/\s+$/)?.[0] ?? ' ') : '';
      translatedChunks.push(candidate + trailingSeparator);
    } finally {
      linked.dispose();
    }
  }

  return {
    ok: true,
    providerId: config.providerId,
    providerLabel: config.providerLabel,
    isExternal: config.isExternal,
    sourceLang: config.sourceLang,
    targetLang: config.targetLang,
    translatedText: translatedChunks.join(''),
  };
}
