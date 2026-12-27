export interface ApprovedTranslationChunk {
  source: string;
  translated: string;
}

export interface LiveTranslationCache {
  signatureKey: string;
  approvedChunks: ApprovedTranslationChunk[];
  activeTail: {
    source: string;
    translated: string;
    checkpoints: ApprovedTranslationChunk[];
  } | null;
}

export type LiveTranslationPlan =
  | { action: 'clear' }
  | { action: 'noop' }
  | { action: 'restore'; translatedText: string; nextCache: LiveTranslationCache }
  | {
      action: 'translate';
      textToSend: string;
      mode: 'append-words' | 'finalize-sentence' | 'sync-tail';
      debounceMs: number;
      baseCache: LiveTranslationCache;
      approvedPrefixEnd: number;
      sliceStart: number;
      prevTailSource: string;
      prevTailTranslated: string;
      targetTailSource: string;
      isCompleteBatch: boolean;
    };

// Sentence terminators across Latin, RTL, Ethiopic, Devanagari, and CJK scripts,
// avoiding decimal points like `3.5` by requiring non-digit or sentence-end context.
const SENTENCE_END_AT_BOUNDARY_RE = /(?:(?<!\d)[.!?]|[\u061F\u3002\uFF01\uFF1F\u1362\u1367\u0964\u0965])[)"'\]\u201D\u2019»]*\s*$/;

/**
 * Finds the character index right after the last completed sentence terminator
 * (including any trailing whitespace after it when nothing non-whitespace follows,
 * or stopping right before the start of the next sentence so leading whitespace
 * stays attached to the active tail).
 */
export function findLastCompletedSentenceEnd(text: string): number {
  let lastEnd = 0;
  // Walk all sentence-ending punctuation spans not immediately between digits (e.g. 3.14).
  const terminatorRe = /(?:(?<!\d)[.!?](?!\d)|[\u061F\u3002\uFF01\uFF1F\u1362\u1367\u0964\u0965])[)"'\]\u201D\u2019»]*/g;
  let match: RegExpExecArray | null;

  while ((match = terminatorRe.exec(text)) !== null) {
    const punctEnd = match.index + match[0].length;
    const after = text.slice(punctEnd);
    // Count terminator as sentence end if followed by whitespace, newline, end of string,
    // or if it is a full-width CJK sentence terminator (which does not use inter-sentence spaces).
    if (
      after.length === 0 ||
      /^\s/.test(after) ||
      /[\u3002\uFF01\uFF1F]/.test(match[0])
    ) {
      lastEnd = punctEnd;
    }
  }

  return lastEnd;
}

export function endsWithSentenceBoundary(text: string): boolean {
  if (!text) return false;
  return SENTENCE_END_AT_BOUNDARY_RE.test(text) || /\n\s*$/.test(text);
}

function endsWithWordDelimiter(text: string): boolean {
  return /[\s,;:،؛\u3001]$/.test(text);
}

function countTrailingWordFragments(text: string): number {
  // Trailing non-delimiter characters after the last delimiter.
  const m = text.match(/([^\s.,!?;:،؛\u061F\u3002\uFF01\uFF1F\u1362\u1367\u0964\u0965\u3001]+)$/);
  return m ? m[1].length : 0;
}

/**
 * Joins an existing translated prefix cleanly with a translated continuation,
 * preserving newline breaks vs single spaces across RTL/LTR scripts.
 */
export function joinTranslatedSegments(
  prefixTranslated: string,
  rawGapAndAddedSource: string,
  addedTranslated: string,
): string {
  const cleanPrefix = prefixTranslated.trimEnd();
  const cleanAdded = addedTranslated.trim();
  if (!cleanPrefix) return cleanAdded;
  if (!cleanAdded) return cleanPrefix;

  if (/\n/.test(rawGapAndAddedSource.match(/^\s*/)?.[0] ?? '')) {
    const newlines = rawGapAndAddedSource.includes('\n\n') ? '\n\n' : '\n';
    return `${cleanPrefix}${newlines}${cleanAdded}`;
  }
  return `${cleanPrefix} ${cleanAdded}`;
}

export function createEmptyLiveCache(signatureKey: string): LiveTranslationCache {
  return {
    signatureKey,
    approvedChunks: [],
    activeTail: null,
  };
}

export function primeLiveTranslationCache(
  sourceText: string,
  translatedText: string,
  signatureKey: string,
): LiveTranslationCache {
  const trimmedSource = sourceText.trim();
  const trimmedTranslated = translatedText.trim();
  if (!trimmedSource || !trimmedTranslated) {
    return createEmptyLiveCache(signatureKey);
  }

  const lastEnd = findLastCompletedSentenceEnd(sourceText);
  // Only lock the full text as an approved sentence chunk if the whole input ends cleanly on a sentence boundary.
  if (lastEnd > 0 && sourceText.slice(lastEnd).trim().length === 0) {
    const exactCompletedSource = sourceText.slice(0, lastEnd);
    return {
      signatureKey,
      approvedChunks: [{ source: exactCompletedSource, translated: trimmedTranslated }],
      activeTail: null,
    };
  }

  return {
    signatureKey,
    approvedChunks: [],
    activeTail: {
      source: sourceText,
      translated: trimmedTranslated,
      checkpoints: [{ source: sourceText, translated: trimmedTranslated }],
    },
  };
}

function renderApprovedPrefix(chunks: ApprovedTranslationChunk[]): {
  sourceLen: number;
  translated: string;
} {
  let sourceLen = 0;
  let translated = '';
  for (const chunk of chunks) {
    sourceLen += chunk.source.length;
    translated = joinTranslatedSegments(translated, chunk.source, chunk.translated);
  }
  return { sourceLen, translated };
}

/**
 * Plans the next live translation step for `fullSourceText`, avoiding full-text
 * re-translation on character additions or deletions:
 * - Preserves already-approved completed sentences without re-sending them.
 * - Restores prior checkpoints on backward deletion with 0 API calls.
 * - Sends only newly appended words while typing within a sentence.
 * - Re-checks full sentence context & syntax when a sentence terminator is added.
 */
export function planLiveTranslationStep(
  cache: LiveTranslationCache | null,
  fullSourceText: string,
  signatureKey: string,
): LiveTranslationPlan {
  if (!fullSourceText.trim()) {
    return { action: 'clear' };
  }

  const usableCache =
    cache && cache.signatureKey === signatureKey ? cache : createEmptyLiveCache(signatureKey);

  // Match longest untouched prefix of approved sentence chunks.
  const keptApproved: ApprovedTranslationChunk[] = [];
  let cursor = 0;
  for (const chunk of usableCache.approvedChunks) {
    if (
      fullSourceText.slice(cursor, cursor + chunk.source.length) === chunk.source
    ) {
      keptApproved.push(chunk);
      cursor += chunk.source.length;
    } else {
      break;
    }
  }

  const approvedMeta = renderApprovedPrefix(keptApproved);
  const unapprovedRemainder = fullSourceText.slice(cursor);
  const trimmedRemainder = unapprovedRemainder.trim();

  if (!trimmedRemainder) {
    const trimmedOut = approvedMeta.translated;
    if (
      keptApproved.length === usableCache.approvedChunks.length &&
      usableCache.activeTail === null
    ) {
      return { action: 'noop' };
    }
    return {
      action: 'restore',
      translatedText: trimmedOut,
      nextCache: {
        signatureKey,
        approvedChunks: keptApproved,
        activeTail: null,
      },
    };
  }

  const normalizedCache: LiveTranslationCache = {
    signatureKey,
    approvedChunks: keptApproved,
    activeTail:
      keptApproved.length === usableCache.approvedChunks.length ? usableCache.activeTail : null,
  };

  // Check if any new complete sentence was finished inside `unapprovedRemainder`.
  const relSentenceEnd = findLastCompletedSentenceEnd(unapprovedRemainder);
  const trailingAfterSentence = unapprovedRemainder.slice(relSentenceEnd);

  if (relSentenceEnd > 0 && trailingAfterSentence.trim().length === 0) {
    // End of sentence reached! Check full context & syntax ONLY for this newly completed sentence batch.
    const sentenceToCheck = unapprovedRemainder.slice(0, relSentenceEnd);
    const prevAllApproved =
      keptApproved.length === usableCache.approvedChunks.length &&
      usableCache.activeTail === null &&
      sentenceToCheck === '';
    if (prevAllApproved) {
      return { action: 'noop' };
    }
    return {
      action: 'translate',
      textToSend: sentenceToCheck.trim(),
      mode: 'finalize-sentence',
      debounceMs: 350,
      baseCache: normalizedCache,
      approvedPrefixEnd: cursor,
      sliceStart: cursor,
      prevTailSource: '',
      prevTailTranslated: '',
      targetTailSource: sentenceToCheck,
      isCompleteBatch: true,
    };
  }

  // Still inside an incomplete sentence (or newly started sentence after relSentenceEnd).
  const prevTail = normalizedCache.activeTail;
  if (prevTail) {
    if (unapprovedRemainder === prevTail.source) {
      return { action: 'noop' };
    }

    // Check checkpoints on deletion or exact edit reversion -> instant 0-credit restore!
    const exactCheckpoint = prevTail.checkpoints.find(
      (cp) => cp.source === unapprovedRemainder || cp.source.trimEnd() === unapprovedRemainder.trimEnd(),
    );
    if (exactCheckpoint && unapprovedRemainder.length <= prevTail.source.length) {
      const nextTail = {
        source: unapprovedRemainder,
        translated: exactCheckpoint.translated,
        checkpoints: prevTail.checkpoints.filter((cp) => cp.source.length <= unapprovedRemainder.length),
      };
      return {
        action: 'restore',
        translatedText: joinTranslatedSegments(
          approvedMeta.translated,
          unapprovedRemainder,
          exactCheckpoint.translated,
        ),
        nextCache: {
          signatureKey,
          approvedChunks: keptApproved,
          activeTail: nextTail,
        },
      };
    }

    // Characters deleted from end (no checkpoint matched yet) -> approve translation as-is for longer idle
    // instead of firing an API request on every Backspace keystroke.
    if (prevTail.source.startsWith(unapprovedRemainder)) {
      const targetTrimmed = unapprovedRemainder.trim();
      const prevTrimmed = prevTail.source.trim();
      const deletedWholeWord =
        targetTrimmed.length === 0 ||
        endsWithWordDelimiter(unapprovedRemainder) ||
        prevTrimmed.split(/\s+/).length > targetTrimmed.split(/\s+/).length;

      return {
        action: 'translate',
        textToSend: trimmedRemainder,
        mode: 'sync-tail',
        debounceMs: deletedWholeWord ? 1100 : 1600,
        baseCache: normalizedCache,
        approvedPrefixEnd: cursor,
        sliceStart: cursor,
        prevTailSource: '',
        prevTailTranslated: '',
        targetTailSource: unapprovedRemainder,
        isCompleteBatch: false,
      };
    }

    // Check clean word-level append onto previously translated tail!
    if (
      relSentenceEnd === 0 &&
      unapprovedRemainder.startsWith(prevTail.source) &&
      prevTail.source.trim().length > 0
    ) {
      const addedRaw = unapprovedRemainder.slice(prevTail.source.length);
      const addedTrimmed = addedRaw.trim();
      if (!addedTrimmed) {
        // User only typed trailing space; keep current approved translation as-is with 0 API calls!
        return { action: 'noop' };
      }

      // Only slice isolated added words when separated cleanly at a word boundary
      // (either prevTail ended with whitespace or addedRaw begins with whitespace).
      const cleanWordBoundary =
        endsWithWordDelimiter(prevTail.source) || /^\s/.test(addedRaw);
      if (cleanWordBoundary) {
        const debounceMs = endsWithWordDelimiter(unapprovedRemainder)
          ? 450
          : countTrailingWordFragments(unapprovedRemainder) > 0
            ? 800
            : 450;

        return {
          action: 'translate',
          textToSend: addedTrimmed,
          mode: 'append-words',
          debounceMs,
          baseCache: normalizedCache,
          approvedPrefixEnd: cursor,
          sliceStart: cursor + prevTail.source.length,
          prevTailSource: prevTail.source,
          prevTailTranslated: prevTail.translated,
          targetTailSource: unapprovedRemainder,
          isCompleteBatch: false,
        };
      }
    }
  }

  // Initial phrase or multi-word edit inside active sentence: wait longer mid-word so typing stays smooth.
  const debounceMs = endsWithSentenceBoundary(unapprovedRemainder)
    ? 350
    : endsWithWordDelimiter(unapprovedRemainder)
      ? 450
      : 750;

  return {
    action: 'translate',
    textToSend: trimmedRemainder,
    mode: 'sync-tail',
    debounceMs,
    baseCache: normalizedCache,
    approvedPrefixEnd: cursor,
    sliceStart: cursor,
    prevTailSource: '',
    prevTailTranslated: '',
    targetTailSource: unapprovedRemainder,
    isCompleteBatch: false,
  };
}

export function applyLiveTranslationResult(
  plan: Extract<LiveTranslationPlan, { action: 'translate' }>,
  translatedChunk: string,
): { fullTranslatedText: string; nextCache: LiveTranslationCache } {
  const approvedMeta = renderApprovedPrefix(plan.baseCache.approvedChunks);
  const cleanChunk = translatedChunk.trim();

  if (plan.isCompleteBatch) {
    const newApproved: ApprovedTranslationChunk = {
      source: plan.targetTailSource,
      translated: cleanChunk,
    };
    const nextApproved = [...plan.baseCache.approvedChunks, newApproved];
    return {
      fullTranslatedText: renderApprovedPrefix(nextApproved).translated,
      nextCache: {
        signatureKey: plan.baseCache.signatureKey,
        approvedChunks: nextApproved,
        activeTail: null,
      },
    };
  }

  const nextTailTranslated =
    plan.mode === 'append-words'
      ? joinTranslatedSegments(
          plan.prevTailTranslated,
          (endsWithWordDelimiter(plan.prevTailSource) ? ' ' : '') +
            plan.targetTailSource.slice(plan.prevTailSource.length),
          cleanChunk,
        )
      : cleanChunk;

  const prevCheckpoints = plan.baseCache.activeTail?.checkpoints ?? [];
  const nextCheckpoints = [
    ...prevCheckpoints.filter((cp) => cp.source !== plan.targetTailSource),
    { source: plan.targetTailSource, translated: nextTailTranslated },
  ].slice(-25);

  return {
    fullTranslatedText: joinTranslatedSegments(
      approvedMeta.translated,
      plan.targetTailSource,
      nextTailTranslated,
    ),
    nextCache: {
      signatureKey: plan.baseCache.signatureKey,
      approvedChunks: plan.baseCache.approvedChunks,
      activeTail: {
        source: plan.targetTailSource,
        translated: nextTailTranslated,
        checkpoints: nextCheckpoints,
      },
    },
  };
}
