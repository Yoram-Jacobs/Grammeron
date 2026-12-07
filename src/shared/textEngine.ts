import type { CheckIssue, IssueCategory } from './types';

export interface TextStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  sentences: number;
  readingTimeMinutes: number;
}

export interface TextSnapshot {
  text: string;
  issues: CheckIssue[];
  label: string;
}

export interface TextSegment {
  kind: 'plain' | 'issue';
  text: string;
  start: number;
  end: number;
  issue?: CheckIssue;
  isSelected?: boolean;
  isSpoken?: boolean;
}

export interface TextRange {
  start: number;
  end: number;
}

export interface ContextWindow {
  prefix: string;
  target: string;
  suffix: string;
  clippedStart: boolean;
  clippedEnd: boolean;
}

export function computeTextStats(text: string): TextStats {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s/g, '').length;
  const sentenceMatches = trimmed.match(/[^.!?]+(?:[.!?]+|$)/g);
  const sentences = trimmed
    ? (sentenceMatches?.filter((part) => part.trim().length > 0).length ?? 1)
    : 0;
  const readingTimeMinutes = words === 0 ? 0 : Math.max(1, Math.ceil(words / 220));

  return {
    words,
    characters,
    charactersNoSpaces,
    sentences,
    readingTimeMinutes,
  };
}

export function rangesOverlap(aStart: number, aLen: number, bStart: number, bLen: number): boolean {
  const aEnd = aStart + Math.max(aLen, 1);
  const bEnd = bStart + Math.max(bLen, 1);
  return aStart < bEnd && bStart < aEnd;
}

export function applyIssueReplacement(
  text: string,
  issues: CheckIssue[],
  issueId: string,
  replacement: string,
): { applied: boolean; nextText: string; nextIssues: CheckIssue[]; reason?: string } {
  const target = issues.find((item) => item.id === issueId);
  if (!target) {
    return { applied: false, nextText: text, nextIssues: issues, reason: 'Issue not found.' };
  }
  if (target.status !== 'open') {
    return {
      applied: false,
      nextText: text,
      nextIssues: issues,
      reason: 'This issue has already been handled.',
    };
  }
  if (target.offset < 0 || target.offset + target.length > text.length) {
    const nextIssues = issues.map((item) =>
      item.id === issueId ? { ...item, status: 'stale' as const } : item,
    );
    return {
      applied: false,
      nextText: text,
      nextIssues,
      reason: 'Text changed since the last check; re-check to refresh positions.',
    };
  }

  const currentSlice = text.slice(target.offset, target.offset + target.length);
  if (currentSlice !== target.originalText) {
    const nextIssues = issues.map((item) =>
      item.id === issueId ? { ...item, status: 'stale' as const } : item,
    );
    return {
      applied: false,
      nextText: text,
      nextIssues,
      reason: 'The text at this location was edited manually. Re-check to update suggestions.',
    };
  }

  const nextText =
    text.slice(0, target.offset) + replacement + text.slice(target.offset + target.length);
  const delta = replacement.length - target.length;
  const targetEnd = target.offset + target.length;

  const nextIssues = issues.map((item) => {
    if (item.id === issueId) {
      return {
        ...item,
        status: 'accepted' as const,
        appliedReplacement: replacement,
      };
    }
    if (item.status !== 'open') {
      return item;
    }
    if (item.offset >= targetEnd) {
      return {
        ...item,
        offset: item.offset + delta,
      };
    }
    if (rangesOverlap(target.offset, target.length, item.offset, item.length)) {
      return {
        ...item,
        status: 'stale' as const,
      };
    }
    return item;
  });

  return { applied: true, nextText, nextIssues };
}

export function applyAllOpenReplacements(
  text: string,
  issues: CheckIssue[],
): { nextText: string; nextIssues: CheckIssue[]; appliedCount: number } {
  const orderedIds = [...issues]
    .filter((item) => item.status === 'open' && item.replacements.length > 0)
    .sort((a, b) => a.offset - b.offset)
    .map((item) => item.id);

  let workingText = text;
  let workingIssues = issues;
  let appliedCount = 0;

  for (const id of orderedIds) {
    const currentIssue = workingIssues.find((item) => item.id === id);
    if (!currentIssue || currentIssue.status !== 'open' || currentIssue.replacements.length === 0) {
      continue;
    }
    const result = applyIssueReplacement(
      workingText,
      workingIssues,
      id,
      currentIssue.replacements[0],
    );
    if (result.applied) {
      workingText = result.nextText;
      workingIssues = result.nextIssues;
      appliedCount += 1;
    } else {
      workingIssues = result.nextIssues;
    }
  }

  return { nextText: workingText, nextIssues: workingIssues, appliedCount };
}

export function dismissIssue(issues: CheckIssue[], issueId: string): CheckIssue[] {
  return issues.map((item) =>
    item.id === issueId && item.status === 'open'
      ? { ...item, status: 'dismissed' as const }
      : item,
  );
}

export function markIssuesStaleOnManualEdit(
  previousText: string,
  nextText: string,
  issues: CheckIssue[],
): CheckIssue[] {
  if (previousText === nextText || issues.length === 0) {
    return issues;
  }

  // Find common prefix and suffix to localize the edit region.
  let prefixLen = 0;
  const minLen = Math.min(previousText.length, nextText.length);
  while (prefixLen < minLen && previousText[prefixLen] === nextText[prefixLen]) {
    prefixLen += 1;
  }

  let prevTail = previousText.length;
  let nextTail = nextText.length;
  while (
    prevTail > prefixLen &&
    nextTail > prefixLen &&
    previousText[prevTail - 1] === nextText[nextTail - 1]
  ) {
    prevTail -= 1;
    nextTail -= 1;
  }

  const editStart = prefixLen;
  const editOldEnd = prevTail;
  const delta = nextText.length - previousText.length;

  return issues.map((item) => {
    if (item.status !== 'open') {
      return item;
    }
    const itemEnd = item.offset + item.length;
    if (itemEnd <= editStart) {
      return item;
    }
    if (item.offset >= editOldEnd) {
      const shiftedOffset = item.offset + delta;
      if (
        shiftedOffset >= 0 &&
        shiftedOffset + item.length <= nextText.length &&
        nextText.slice(shiftedOffset, shiftedOffset + item.length) === item.originalText
      ) {
        return { ...item, offset: shiftedOffset };
      }
      return { ...item, status: 'stale' as const };
    }
    if (
      editStart === editOldEnd &&
      delta > 0 &&
      item.offset < editStart &&
      itemEnd >= editStart
    ) {
      const shiftedOffset = item.offset + delta;
      if (
        shiftedOffset >= 0 &&
        shiftedOffset + item.length <= nextText.length &&
        nextText.slice(shiftedOffset, shiftedOffset + item.length) === item.originalText
      ) {
        return { ...item, offset: shiftedOffset };
      }
    }
    return { ...item, status: 'stale' as const };
  });
}

export function buildAnnotatedSegments(
  text: string,
  issues: CheckIssue[],
  selectedIssueId: string | null,
): TextSegment[] {
  if (!text) {
    return [];
  }

  const validOpen = issues
    .filter(
      (issue) =>
        issue.status === 'open' &&
        issue.length > 0 &&
        issue.offset >= 0 &&
        issue.offset + issue.length <= text.length &&
        text.slice(issue.offset, issue.offset + issue.length) === issue.originalText,
    )
    .sort((a, b) => a.offset - b.offset || b.length - a.length);

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const issue of validOpen) {
    if (issue.offset < cursor) {
      // Overlapping issue: skip inline highlight to avoid duplicating characters; it remains visible in the Issue List.
      continue;
    }
    if (issue.offset > cursor) {
      segments.push({
        kind: 'plain',
        text: text.slice(cursor, issue.offset),
        start: cursor,
        end: issue.offset,
      });
    }
    const end = issue.offset + issue.length;
    segments.push({
      kind: 'issue',
      text: text.slice(issue.offset, end),
      start: issue.offset,
      end,
      issue,
      isSelected: issue.id === selectedIssueId,
    });
    cursor = end;
  }

  if (cursor < text.length) {
    segments.push({
      kind: 'plain',
      text: text.slice(cursor),
      start: cursor,
      end: text.length,
    });
  }

  return segments;
}

/**
 * Splits annotated segments cleanly around an active spoken-word range so the
 * spoken highlight composes without disturbing grammar/spelling underlines.
 */
export function applySpokenHighlight(
  segments: TextSegment[],
  spokenRange: TextRange | null,
): TextSegment[] {
  if (!spokenRange || spokenRange.end <= spokenRange.start) {
    return segments;
  }

  const out: TextSegment[] = [];
  for (const seg of segments) {
    if (seg.end <= spokenRange.start || seg.start >= spokenRange.end) {
      out.push(seg);
      continue;
    }

    if (seg.start < spokenRange.start) {
      const prefixLen = spokenRange.start - seg.start;
      out.push({
        ...seg,
        text: seg.text.slice(0, prefixLen),
        end: spokenRange.start,
        isSpoken: false,
      });
    }

    const overlapStart = Math.max(seg.start, spokenRange.start);
    const overlapEnd = Math.min(seg.end, spokenRange.end);
    out.push({
      ...seg,
      text: seg.text.slice(overlapStart - seg.start, overlapEnd - seg.start),
      start: overlapStart,
      end: overlapEnd,
      isSpoken: true,
    });

    if (seg.end > spokenRange.end) {
      out.push({
        ...seg,
        text: seg.text.slice(spokenRange.end - seg.start),
        start: spokenRange.end,
        isSpoken: false,
      });
    }
  }
  return out;
}

export function extractContextWindow(
  text: string,
  offset: number,
  length: number,
  radius = 24,
): ContextWindow {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  const safeEnd = Math.max(safeOffset, Math.min(offset + length, text.length));
  const start = Math.max(0, safeOffset - radius);
  const end = Math.min(text.length, safeEnd + radius);

  return {
    prefix: text.slice(start, safeOffset),
    target: text.slice(safeOffset, safeEnd),
    suffix: text.slice(safeEnd, end),
    clippedStart: start > 0,
    clippedEnd: end < text.length,
  };
}

export function groupIssuesByCategory(
  issues: CheckIssue[],
): Record<IssueCategory, CheckIssue[]> {
  const grouped: Record<IssueCategory, CheckIssue[]> = {
    spelling: [],
    grammar: [],
    punctuation: [],
    style: [],
    synonym: [],
  };

  for (const issue of issues) {
    grouped[issue.category].push(issue);
  }
  return grouped;
}

export const SAMPLE_DRAFT_TEXT = `She dont have a apple for the meeting, and the the agenda was sent out yesterady.
Teh team recieved alot of feedback about there proposal , which was written quickly.
Each of the managers are reviewing the draft before we share it publically.`;
