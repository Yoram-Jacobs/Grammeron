import {
  endsWithSentenceBoundary,
  extractCompletedSentenceSpans,
  findLastCompletedSentenceEnd,
} from './liveTranslation';
import type { CheckIssue } from './types';

export interface CheckedSentenceChunk {
  source: string;
  issues: CheckIssue[]; // offsets relative to `source`
}

export interface LiveCheckCache {
  signatureKey: string;
  checkedSentences: CheckedSentenceChunk[];
  activeTail: {
    source: string;
    issues: CheckIssue[]; // offsets relative to `activeTail.source`
  } | null;
}

export type LiveCheckPlan =
  | { action: 'clear' }
  | { action: 'noop' }
  | { action: 'restore'; issues: CheckIssue[]; nextCache: LiveCheckCache }
  | {
      action: 'check';
      textToSend: string;
      sliceBaseOffset: number;
      debounceMs: number;
      baseCache: LiveCheckCache;
      keptPrefix: CheckedSentenceChunk[];
      keptSuffix: CheckedSentenceChunk[];
      middleSource: string;
      isCompleteBatch: boolean;
    };

function endsWithWordDelimiter(text: string): boolean {
  return /[\s,;:،؛\u3001]$/.test(text);
}

export function createEmptyLiveCheckCache(signatureKey: string): LiveCheckCache {
  return {
    signatureKey,
    checkedSentences: [],
    activeTail: null,
  };
}

function partitionIssuesForSpans(
  rawSpans: string[],
  fullText: string,
  allIssues: CheckIssue[],
): LiveCheckCache['checkedSentences'] {
  const result: CheckedSentenceChunk[] = [];
  let cursor = 0;

  for (const span of rawSpans) {
    const start = cursor;
    const end = cursor + span.length;
    const spanIssues = allIssues
      .filter((issue) => issue.offset >= start && issue.offset < end)
      .map((issue) => ({
        ...issue,
        offset: issue.offset - start,
      }));
    result.push({ source: fullText.slice(start, end), issues: spanIssues });
    cursor = end;
  }

  return result;
}

/**
 * Stores a full-document check result (or post-manual-fix state) partitioned cleanly by
 * completed sentence so future typing or middle edits never re-send untouched sentences.
 */
export function primeLiveCheckCache(
  fullText: string,
  issues: CheckIssue[],
  signatureKey: string,
): LiveCheckCache {
  if (!fullText.trim()) {
    return createEmptyLiveCheckCache(signatureKey);
  }

  const lastSentenceEnd = findLastCompletedSentenceEnd(fullText);
  const completedText = lastSentenceEnd > 0 ? fullText.slice(0, lastSentenceEnd) : '';
  const spans = completedText ? extractCompletedSentenceSpans(completedText) : [];
  const checkedSentences = partitionIssuesForSpans(spans, fullText, issues);

  const tailSource = fullText.slice(lastSentenceEnd);
  const activeTail =
    tailSource.trim().length > 0
      ? {
          source: tailSource,
          issues: issues
            .filter((issue) => issue.offset >= lastSentenceEnd)
            .map((issue) => ({
              ...issue,
              offset: issue.offset - lastSentenceEnd,
            })),
        }
      : null;

  return {
    signatureKey,
    checkedSentences,
    activeTail,
  };
}

function materializeIssues(
  prefixChunks: CheckedSentenceChunk[],
  middleSource: string,
  middleIssuesRel: CheckIssue[],
  suffixChunks: CheckedSentenceChunk[],
): CheckIssue[] {
  const merged: CheckIssue[] = [];
  const seenIds = new Set<string>();
  let uniqueSeq = 1;

  const pushShifted = (list: CheckIssue[], baseOffset: number) => {
    for (const item of list) {
      let id = item.id;
      if (seenIds.has(id)) {
        id = `${item.id}-m${uniqueSeq++}`;
      }
      seenIds.add(id);
      merged.push({
        ...item,
        id,
        offset: item.offset + baseOffset,
      });
    }
  };

  let cursor = 0;
  for (const chunk of prefixChunks) {
    pushShifted(chunk.issues, cursor);
    cursor += chunk.source.length;
  }

  pushShifted(middleIssuesRel, cursor);
  cursor += middleSource.length;

  for (const chunk of suffixChunks) {
    pushShifted(chunk.issues, cursor);
    cursor += chunk.source.length;
  }

  merged.sort((a, b) => a.offset - b.offset);
  return merged;
}

/**
 * Plans incremental proofreading in Write & Check:
 * - Never re-sends untouched leading or trailing completed sentences.
 * - Restores cached sentence issues on deletions/edits that land cleanly on boundaries.
 * - Delays checks past mid-word keystrokes and character backspaces.
 */
export function planLiveCheckStep(
  cache: LiveCheckCache | null,
  fullText: string,
  signatureKey: string,
  isLocalOllama = false,
): LiveCheckPlan {
  if (!fullText.trim()) {
    return { action: 'clear' };
  }

  const usable =
    cache && cache.signatureKey === signatureKey ? cache : createEmptyLiveCheckCache(signatureKey);

  // 1. Match longest untouched prefix of checked completed sentences.
  const keptPrefix: CheckedSentenceChunk[] = [];
  let prefixEnd = 0;
  for (const chunk of usable.checkedSentences) {
    if (fullText.slice(prefixEnd, prefixEnd + chunk.source.length) === chunk.source) {
      keptPrefix.push(chunk);
      prefixEnd += chunk.source.length;
    } else {
      break;
    }
  }

  // 2. Match untouched trailing completed sentences from right end if a middle sentence changed.
  const keptSuffix: CheckedSentenceChunk[] = [];
  let suffixStart = fullText.length;
  if (prefixEnd < fullText.length && keptPrefix.length < usable.checkedSentences.length) {
    const trimmedRightLen = fullText.trimEnd().length;
    let rightCursor = trimmedRightLen;
    for (let i = usable.checkedSentences.length - 1; i > keptPrefix.length; i -= 1) {
      const candidate = usable.checkedSentences[i];
      const expectedStart = rightCursor - candidate.source.length;
      if (
        expectedStart > prefixEnd &&
        fullText.slice(expectedStart, rightCursor) === candidate.source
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

  const middleSource = fullText.slice(prefixEnd, suffixStart);
  const trimmedMiddle = middleSource.trim();

  // Only prefix (+ optional suffix) remains; restore without calling provider.
  if (!trimmedMiddle) {
    const combined = [...keptPrefix, ...keptSuffix];
    if (
      keptPrefix.length === usable.checkedSentences.length &&
      keptSuffix.length === 0 &&
      usable.activeTail === null
    ) {
      return { action: 'noop' };
    }
    return {
      action: 'restore',
      issues: materializeIssues(combined, '', [], []),
      nextCache: {
        signatureKey,
        checkedSentences: combined,
        activeTail: null,
      },
    };
  }

  const normalizedTail =
    keptPrefix.length === usable.checkedSentences.length && keptSuffix.length === 0
      ? usable.activeTail
      : null;

  if (normalizedTail && middleSource === normalizedTail.source) {
    return { action: 'noop' };
  }

  const leadingWs = middleSource.length - middleSource.trimStart().length;
  const sliceBaseOffset = prefixEnd + leadingWs;

  const isDeletingTail = Boolean(
    normalizedTail && normalizedTail.source.startsWith(middleSource),
  );
  const relSentenceEnd = findLastCompletedSentenceEnd(middleSource);
  const isCompleteBatch =
    keptSuffix.length > 0
      ? endsWithSentenceBoundary(middleSource)
      : relSentenceEnd > 0 && middleSource.slice(relSentenceEnd).trim().length === 0;

  const hasPriorChecks = usable.checkedSentences.length > 0 || normalizedTail !== null;
  let debounceMs: number;
  if (isDeletingTail) {
    debounceMs = isLocalOllama ? 1900 : 1500;
  } else if (isCompleteBatch) {
    debounceMs = isLocalOllama ? 1050 : 450;
  } else if (endsWithWordDelimiter(middleSource)) {
    debounceMs = isLocalOllama ? 1300 : 750;
  } else if (hasPriorChecks) {
    // Mid-word characters after existing checks wait for pause/word boundary instead of firing per char.
    debounceMs = isLocalOllama ? 1600 : 1150;
  } else {
    debounceMs = isLocalOllama ? 1200 : 650;
  }

  return {
    action: 'check',
    textToSend: trimmedMiddle,
    sliceBaseOffset,
    debounceMs,
    baseCache: usable,
    keptPrefix,
    keptSuffix,
    middleSource,
    isCompleteBatch,
  };
}

export function applyLiveCheckResult(
  plan: Extract<LiveCheckPlan, { action: 'check' }>,
  returnedSliceIssues: CheckIssue[],
): { issues: CheckIssue[]; nextCache: LiveCheckCache } {
  const leadingShift = plan.sliceBaseOffset - plan.keptPrefix.reduce((s, c) => s + c.source.length, 0);
  const middleIssuesRel = returnedSliceIssues.map((issue) => ({
    ...issue,
    offset: issue.offset + leadingShift,
  }));

  if (plan.keptSuffix.length > 0 || plan.isCompleteBatch) {
    const spans = extractCompletedSentenceSpans(plan.middleSource);
    const coveredLen = spans.reduce((s, sp) => s + sp.length, 0);
    const middleChunks: CheckedSentenceChunk[] =
      spans.length > 0 && coveredLen === plan.middleSource.length
        ? partitionIssuesForSpans(spans, plan.middleSource, middleIssuesRel)
        : [{ source: plan.middleSource, issues: middleIssuesRel }];

    const nextChecked = [...plan.keptPrefix, ...middleChunks, ...plan.keptSuffix];
    const issues = materializeIssues(plan.keptPrefix, plan.middleSource, middleIssuesRel, plan.keptSuffix);
    return {
      issues,
      nextCache: {
        signatureKey: plan.baseCache.signatureKey,
        checkedSentences: nextChecked,
        activeTail: null,
      },
    };
  }

  const issues = materializeIssues(plan.keptPrefix, plan.middleSource, middleIssuesRel, []);
  return {
    issues,
    nextCache: {
      signatureKey: plan.baseCache.signatureKey,
      checkedSentences: plan.keptPrefix,
      activeTail: {
        source: plan.middleSource,
        issues: middleIssuesRel,
      },
    },
  };
}
