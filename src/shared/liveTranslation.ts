export interface ApprovedTranslationChunk {
  source: string;
  translated: string;
  checkpoints?: Array<{ source: string; translated: string }>;
}

export interface LiveTranslationCache {
  signatureKey: string;
  approvedChunks: ApprovedTranslationChunk[];
  activeTail: {
    source: string;
    translated: string;
    checkpoints: Array<{ source: string; translated: string }>;
  } | null;
}

export type LiveTranslationPlan =
  | { action: 'clear' }
  | { action: 'noop' }
  | { action: 'restore'; translatedText: string; nextCache: LiveTranslationCache }
  | {
      action: 'translate';
      textToSend: string;
      mode: 'append-words' | 'finalize-sentence' | 'sync-tail' | 'edit-middle';
      debounceMs: number;
      baseCache: LiveTranslationCache;
      keptPrefix: ApprovedTranslationChunk[];
      keptSuffix: ApprovedTranslationChunk[];
      prevTailSource: string;
      prevTailTranslated: string;
      targetTailSource: string;
      isCompleteBatch: boolean;
      priorCheckpoints: Array<{ source: string; translated: string }>;
    };

const SENTENCE_END_AT_BOUNDARY_RE =
  /(?:(?<!\d)[.!?]|[\u061F\u3002\uFF01\uFF1F\u1362\u1367\u0964\u0965])[)"'\]\u201D\u2019»]*\s*$/;

const TERMINATOR_RE =
  /(?:(?<!\d)[.!?](?!\d)|[\u061F\u3002\uFF01\uFF1F\u1362\u1367\u0964\u0965])[)"'\]\u201D\u2019»]*/g;

/**
 * Finds the character index right after the last completed sentence terminator
 * while ignoring decimal numbers like `3.5`.
 */
export function findLastCompletedSentenceEnd(text: string): number {
  let lastEnd = 0;
  const re = new RegExp(TERMINATOR_RE.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const punctEnd = match.index + match[0].length;
    const after = text.slice(punctEnd);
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

/**
 * Extracts individual raw sentence spans (including leading inter-sentence whitespace)
 * up through each terminator so pasted multi-sentence drafts lock sentence-by-sentence.
 */
export function extractCompletedSentenceSpans(text: string): string[] {
  const spans: string[] = [];
  const re = new RegExp(TERMINATOR_RE.source, 'g');
  let start = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    const punctEnd = match.index + match[0].length;
    const after = text.slice(punctEnd);
    if (
      after.length === 0 ||
      /^\s/.test(after) ||
      /[\u3002\uFF01\uFF1F]/.test(match[0])
    ) {
      spans.push(text.slice(start, punctEnd));
      start = punctEnd;
    }
  }

  return spans;
}

function splitChunkBatchIntoSentences(
  sourceBatch: string,
  translatedBatch: string,
  checkpoints?: Array<{ source: string; translated: string }>,
): ApprovedTranslationChunk[] {
  const srcSpans = extractCompletedSentenceSpans(sourceBatch);
  const trSpans = extractCompletedSentenceSpans(translatedBatch.trim());
  if (
    srcSpans.length >= 2 &&
    srcSpans.length === trSpans.length &&
    srcSpans.join('') === sourceBatch
  ) {
    return srcSpans.map((src, idx) => ({
      source: src,
      translated: trSpans[idx].trim(),
      ...(idx === srcSpans.length - 1 && checkpoints ? { checkpoints } : {}),
    }));
  }
  return [
    {
      source: sourceBatch,
      translated: translatedBatch.trim(),
      ...(checkpoints ? { checkpoints } : {}),
    },
  ];
}

export function endsWithSentenceBoundary(text: string): boolean {
  if (!text) return false;
  return SENTENCE_END_AT_BOUNDARY_RE.test(text) || /\n\s*$/.test(text);
}

function endsWithWordDelimiter(text: string): boolean {
  return /[\s,;:،؛\u3001]$/.test(text);
}

function countTrailingWordFragments(text: string): number {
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
  if (lastEnd > 0 && sourceText.slice(lastEnd).trim().length === 0) {
    const exactCompletedSource = sourceText.slice(0, lastEnd);
    return {
      signatureKey,
      approvedChunks: splitChunkBatchIntoSentences(exactCompletedSource, trimmedTranslated),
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

function renderApprovedChunks(chunks: ApprovedTranslationChunk[]): {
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

function combineRenderedParts(
  prefixChunks: ApprovedTranslationChunk[],
  middleSource: string,
  middleTranslated: string,
  suffixChunks: ApprovedTranslationChunk[],
): string {
  let out = renderApprovedChunks(prefixChunks).translated;
  if (middleTranslated.trim()) {
    out = joinTranslatedSegments(out, middleSource, middleTranslated);
  }
  for (const chunk of suffixChunks) {
    out = joinTranslatedSegments(out, chunk.source, chunk.translated);
  }
  return out;
}

/**
 * Plans the next live translation step for `fullSourceText`:
 * - Preserves untouched leading AND trailing completed sentences without re-sending them.
 * - Restores prior checkpoints (including pre-punctuation drafts) with 0 API calls.
 * - Sends only newly appended words while typing within a sentence.
 * - Checks full sentence context & syntax when a sentence terminator completes a sentence.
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

  // 1. Match longest untouched prefix of approved sentence chunks.
  const keptPrefix: ApprovedTranslationChunk[] = [];
  let prefixEnd = 0;
  for (const chunk of usableCache.approvedChunks) {
    if (fullSourceText.slice(prefixEnd, prefixEnd + chunk.source.length) === chunk.source) {
      keptPrefix.push(chunk);
      prefixEnd += chunk.source.length;
    } else {
      break;
    }
  }

  // 2. If a chunk mismatched mid-draft, also preserve any untouched trailing completed sentences!
  const keptSuffix: ApprovedTranslationChunk[] = [];
  let suffixStart = fullSourceText.length;
  if (prefixEnd === fullSourceText.length || fullSourceText.slice(prefixEnd).trim().length === 0) {
    // Everything remaining is trailing whitespace after keptPrefix.
    suffixStart = fullSourceText.length;
  } else if (keptPrefix.length < usableCache.approvedChunks.length) {
    const trimmedRightLen = fullSourceText.trimEnd().length;
    let rightCursor = trimmedRightLen;
    for (let i = usableCache.approvedChunks.length - 1; i > keptPrefix.length; i -= 1) {
      const candidate = usableCache.approvedChunks[i];
      const expectedStart = rightCursor - candidate.source.length;
      if (
        expectedStart > prefixEnd &&
        fullSourceText.slice(expectedStart, rightCursor) === candidate.source
      ) {
        keptSuffix.unshift(candidate);
        rightCursor = expectedStart;
      } else {
        break;
      }
    }
    if (keptSuffix.length > 0) {
      suffixStart = rightCursor;
    }
  }

  const prefixMeta = renderApprovedChunks(keptPrefix);
  const middleSource = fullSourceText.slice(prefixEnd, suffixStart);
  const trimmedMiddle = middleSource.trim();

  // Middle edit deleted cleanly leaving only prefix (+ optional suffix): 0 API calls!
  if (!trimmedMiddle) {
    const combinedChunks = [...keptPrefix, ...keptSuffix];
    if (
      keptPrefix.length === usableCache.approvedChunks.length &&
      keptSuffix.length === 0 &&
      usableCache.activeTail === null
    ) {
      return { action: 'noop' };
    }
    return {
      action: 'restore',
      translatedText: renderApprovedChunks(combinedChunks).translated,
      nextCache: {
        signatureKey,
        approvedChunks: combinedChunks,
        activeTail: null,
      },
    };
  }

  // Middle sentence edit while trailing completed sentences remained untouched:
  // Re-translate ONLY `trimmedMiddle` instead of touching preceding or following sentences.
  if (keptSuffix.length > 0) {
    const mismatchIdx = keptPrefix.length;
    const oldEditedChunk = usableCache.approvedChunks[mismatchIdx];
    const matchesCheckpoint = oldEditedChunk?.checkpoints?.find(
      (cp) => cp.source === middleSource || cp.source.trimEnd() === middleSource.trimEnd(),
    );
    if (matchesCheckpoint) {
      const nextApproved = [
        ...keptPrefix,
        ...splitChunkBatchIntoSentences(middleSource, matchesCheckpoint.translated),
        ...keptSuffix,
      ];
      return {
        action: 'restore',
        translatedText: combineRenderedParts(keptPrefix, middleSource, matchesCheckpoint.translated, keptSuffix),
        nextCache: {
          signatureKey,
          approvedChunks: nextApproved,
          activeTail: null,
        },
      };
    }

    const isShorter = Boolean(oldEditedChunk && middleSource.length < oldEditedChunk.source.length);
    return {
      action: 'translate',
      textToSend: trimmedMiddle,
      mode: 'edit-middle',
      debounceMs: isShorter ? 1300 : endsWithSentenceBoundary(middleSource) ? 500 : 950,
      baseCache: usableCache,
      keptPrefix,
      keptSuffix,
      prevTailSource: '',
      prevTailTranslated: '',
      targetTailSource: middleSource,
      isCompleteBatch: endsWithSentenceBoundary(middleSource),
      priorCheckpoints: oldEditedChunk?.checkpoints ?? [],
    };
  }

  // Collect any checkpoints attached to an invalidated chunk (e.g. user deleted trailing "." off last sentence).
  const droppedChunkCheckpoints =
    keptPrefix.length === usableCache.approvedChunks.length - 1
      ? usableCache.approvedChunks[keptPrefix.length]?.checkpoints ?? []
      : [];

  const normalizedTail =
    keptPrefix.length === usableCache.approvedChunks.length
      ? usableCache.activeTail
      : droppedChunkCheckpoints.length > 0
        ? {
            source: usableCache.approvedChunks[keptPrefix.length].source,
            translated: usableCache.approvedChunks[keptPrefix.length].translated,
            checkpoints: droppedChunkCheckpoints,
          }
        : null;

  const normalizedCache: LiveTranslationCache = {
    signatureKey,
    approvedChunks: keptPrefix,
    activeTail: normalizedTail,
  };

  // Check if user just backspaced "." on the last locked sentence and matches its saved pre-punctuation checkpoint!
  if (droppedChunkCheckpoints.length > 0) {
    const prePunctMatch = droppedChunkCheckpoints.find(
      (cp) => cp.source === middleSource || cp.source.trimEnd() === middleSource.trimEnd(),
    );
    if (prePunctMatch) {
      return {
        action: 'restore',
        translatedText: joinTranslatedSegments(
          prefixMeta.translated,
          middleSource,
          prePunctMatch.translated,
        ),
        nextCache: {
          signatureKey,
          approvedChunks: keptPrefix,
          activeTail: {
            source: middleSource,
            translated: prePunctMatch.translated,
            checkpoints: droppedChunkCheckpoints.filter((cp) => cp.source.length <= middleSource.length),
          },
        },
      };
    }
  }

  // Check if any new complete sentence was finished inside `middleSource`.
  const relSentenceEnd = findLastCompletedSentenceEnd(middleSource);
  const trailingAfterSentence = middleSource.slice(relSentenceEnd);

  if (relSentenceEnd > 0 && trailingAfterSentence.trim().length === 0) {
    const sentenceToCheck = middleSource.slice(0, relSentenceEnd);
    return {
      action: 'translate',
      textToSend: sentenceToCheck.trim(),
      mode: 'finalize-sentence',
      debounceMs: 350,
      baseCache: normalizedCache,
      keptPrefix,
      keptSuffix: [],
      prevTailSource: '',
      prevTailTranslated: '',
      targetTailSource: sentenceToCheck,
      isCompleteBatch: true,
      priorCheckpoints: normalizedTail?.checkpoints ?? [],
    };
  }

  if (normalizedTail) {
    if (middleSource === normalizedTail.source) {
      return { action: 'noop' };
    }

    // Restore prior checkpoint on deletion -> 0 API calls!
    const exactCheckpoint = normalizedTail.checkpoints.find(
      (cp) => cp.source === middleSource || cp.source.trimEnd() === middleSource.trimEnd(),
    );
    if (exactCheckpoint && middleSource.length <= normalizedTail.source.length) {
      const nextTail = {
        source: middleSource,
        translated: exactCheckpoint.translated,
        checkpoints: normalizedTail.checkpoints.filter((cp) => cp.source.length <= middleSource.length),
      };
      return {
        action: 'restore',
        translatedText: joinTranslatedSegments(
          prefixMeta.translated,
          middleSource,
          exactCheckpoint.translated,
        ),
        nextCache: {
          signatureKey,
          approvedChunks: keptPrefix,
          activeTail: nextTail,
        },
      };
    }

    // Character deletions inside the trailing phrase: approve translation as-is and wait longer before re-syncing.
    if (normalizedTail.source.startsWith(middleSource)) {
      const targetTrimmed = middleSource.trim();
      const prevTrimmed = normalizedTail.source.trim();
      const deletedWholeWord =
        targetTrimmed.length === 0 ||
        endsWithWordDelimiter(middleSource) ||
        prevTrimmed.split(/\s+/).length > targetTrimmed.split(/\s+/).length;

      return {
        action: 'translate',
        textToSend: trimmedMiddle,
        mode: 'sync-tail',
        debounceMs: deletedWholeWord ? 1100 : 1600,
        baseCache: normalizedCache,
        keptPrefix,
        keptSuffix: [],
        prevTailSource: '',
        prevTailTranslated: '',
        targetTailSource: middleSource,
        isCompleteBatch: false,
        priorCheckpoints: normalizedTail.checkpoints,
      };
    }

    // Append newly added words at the end without re-sending existing text!
    if (
      relSentenceEnd === 0 &&
      middleSource.startsWith(normalizedTail.source) &&
      normalizedTail.source.trim().length > 0
    ) {
      const addedRaw = middleSource.slice(normalizedTail.source.length);
      const addedTrimmed = addedRaw.trim();
      if (!addedTrimmed) {
        return { action: 'noop' };
      }

      const cleanWordBoundary =
        endsWithWordDelimiter(normalizedTail.source) || /^\s/.test(addedRaw);
      if (cleanWordBoundary) {
        const hasPartialTail = countTrailingWordFragments(middleSource) > 0;
        const debounceMs = endsWithWordDelimiter(middleSource)
          ? 450
          : hasPartialTail
            ? 950
            : 450;

        return {
          action: 'translate',
          textToSend: addedTrimmed,
          mode: 'append-words',
          debounceMs,
          baseCache: normalizedCache,
          keptPrefix,
          keptSuffix: [],
          prevTailSource: normalizedTail.source,
          prevTailTranslated: normalizedTail.translated,
          targetTailSource: middleSource,
          isCompleteBatch: false,
          priorCheckpoints: normalizedTail.checkpoints,
        };
      }
    }
  }

  // Initial phrase or multi-word tail sync: avoid firing while rapidly typing characters inside a word.
  const hasPriorContent = usableCache.approvedChunks.length > 0 || normalizedTail !== null;
  const debounceMs = endsWithSentenceBoundary(middleSource)
    ? 350
    : endsWithWordDelimiter(middleSource)
      ? 450
      : hasPriorContent
        ? 1000
        : 700;

  return {
    action: 'translate',
    textToSend: trimmedMiddle,
    mode: 'sync-tail',
    debounceMs,
    baseCache: normalizedCache,
    keptPrefix,
    keptSuffix: [],
    prevTailSource: '',
    prevTailTranslated: '',
    targetTailSource: middleSource,
    isCompleteBatch: false,
    priorCheckpoints: normalizedTail?.checkpoints ?? [],
  };
}

export function applyLiveTranslationResult(
  plan: Extract<LiveTranslationPlan, { action: 'translate' }>,
  translatedChunk: string,
): { fullTranslatedText: string; nextCache: LiveTranslationCache } {
  const cleanChunk = translatedChunk.trim();

  if (plan.mode === 'edit-middle') {
    const updatedMiddle = splitChunkBatchIntoSentences(
      plan.targetTailSource,
      cleanChunk,
      plan.priorCheckpoints,
    );
    const nextApproved = [...plan.keptPrefix, ...updatedMiddle, ...plan.keptSuffix];
    return {
      fullTranslatedText: combineRenderedParts(
        plan.keptPrefix,
        plan.targetTailSource,
        cleanChunk,
        plan.keptSuffix,
      ),
      nextCache: {
        signatureKey: plan.baseCache.signatureKey,
        approvedChunks: nextApproved,
        activeTail: null,
      },
    };
  }

  if (plan.isCompleteBatch) {
    const nextMiddleChunks = splitChunkBatchIntoSentences(
      plan.targetTailSource,
      cleanChunk,
      plan.priorCheckpoints.slice(-15),
    );
    const nextApproved = [...plan.keptPrefix, ...nextMiddleChunks];
    return {
      fullTranslatedText: renderApprovedChunks(nextApproved).translated,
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

  const nextCheckpoints = [
    ...plan.priorCheckpoints.filter((cp) => cp.source !== plan.targetTailSource),
    { source: plan.targetTailSource, translated: nextTailTranslated },
  ].slice(-25);

  const prefixTranslated = renderApprovedChunks(plan.keptPrefix).translated;
  return {
    fullTranslatedText: joinTranslatedSegments(
      prefixTranslated,
      plan.targetTailSource,
      nextTailTranslated,
    ),
    nextCache: {
      signatureKey: plan.baseCache.signatureKey,
      approvedChunks: plan.keptPrefix,
      activeTail: {
        source: plan.targetTailSource,
        translated: nextTailTranslated,
        checkpoints: nextCheckpoints,
      },
    },
  };
}
