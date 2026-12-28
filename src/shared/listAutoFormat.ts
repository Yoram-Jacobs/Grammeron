const HEBREW_LETTERS = [
  'א',
  'ב',
  'ג',
  'ד',
  'ה',
  'ו',
  'ז',
  'ח',
  'ט',
  'י',
  'כ',
  'ל',
  'מ',
  'נ',
  'ס',
  'ע',
  'פ',
  'צ',
  'ק',
  'ר',
  'ש',
  'ת',
];

export interface ListAutoFormatResult {
  nextText: string;
  nextCursor: number;
}

function resolveNextListPrefix(lineBeforeCursor: string): {
  prefixLength: number;
  nextPrefix: string;
} | null {
  // 1. Task checklist items: "- [ ] ", "- [x] ", "* [ ] "
  const taskMatch = lineBeforeCursor.match(/^([ \t]*)([-*])\s+\[[ xX]\](\s+)/);
  if (taskMatch) {
    const [, indent, bullet] = taskMatch;
    return {
      prefixLength: taskMatch[0].length,
      nextPrefix: `${indent}${bullet} [ ] `,
    };
  }

  // 2. Numeric ordered lists: "1. ", "2) "
  const numMatch = lineBeforeCursor.match(/^([ \t]*)(\d+)([.)])(\s+)/);
  if (numMatch) {
    const [, indent, rawNum, delim] = numMatch;
    const nextNum = Number(rawNum) + 1;
    return {
      prefixLength: numMatch[0].length,
      nextPrefix: `${indent}${nextNum}${delim} `,
    };
  }

  // 3. Single ASCII letter lists: "A. ", "b) "
  const alphaMatch = lineBeforeCursor.match(/^([ \t]*)([A-Za-z])([.)])(\s+)/);
  if (alphaMatch) {
    const [, indent, letter, delim] = alphaMatch;
    const code = letter.charCodeAt(0);
    const isUpper = code >= 65 && code <= 90;
    const maxCode = isUpper ? 90 : 122;
    const nextChar = code < maxCode ? String.fromCharCode(code + 1) : '';
    return {
      prefixLength: alphaMatch[0].length,
      nextPrefix: nextChar ? `${indent}${nextChar}${delim} ` : '',
    };
  }

  // 4. Hebrew letter lists: "א. ", "ב) "
  const heMatch = lineBeforeCursor.match(/^([ \t]*)([\u05D0-\u05EA])([.)])(\s+)/);
  if (heMatch) {
    const [, indent, letter, delim] = heMatch;
    const idx = HEBREW_LETTERS.indexOf(letter);
    const nextHeb = idx >= 0 && idx + 1 < HEBREW_LETTERS.length ? HEBREW_LETTERS[idx + 1] : '';
    return {
      prefixLength: heMatch[0].length,
      nextPrefix: nextHeb ? `${indent}${nextHeb}${delim} ` : '',
    };
  }

  // 5. Dashes, asterisks, and dot bullets: "- ", "* ", "• ", "· ", "◦ ", "▪ "
  const bulletMatch = lineBeforeCursor.match(/^([ \t]*)([-*•·◦▪])(\s+)/);
  if (bulletMatch) {
    const [, indent, bullet] = bulletMatch;
    return {
      prefixLength: bulletMatch[0].length,
      nextPrefix: `${indent}${bullet} `,
    };
  }

  return null;
}

/**
 * Computes auto-formatted list continuation when pressing Enter inside a list item,
 * or exits the list cleanly when pressing Enter on an empty list marker line.
 * Returns `null` when the active line does not start with a recognized list marker.
 */
export function handleListAutoFormatEnter(
  text: string,
  selectionStart: number,
  selectionEnd = selectionStart,
): ListAutoFormatResult | null {
  const safeStart = Math.max(0, Math.min(selectionStart, text.length));
  const safeEnd = Math.max(safeStart, Math.min(selectionEnd, text.length));

  const lineStart = text.lastIndexOf('\n', safeStart - 1) + 1;
  const rawLineEnd = text.indexOf('\n', safeEnd);
  const lineEnd = rawLineEnd === -1 ? text.length : rawLineEnd;

  const lineBeforeCursor = text.slice(lineStart, safeStart);
  const parsed = resolveNextListPrefix(lineBeforeCursor);
  if (!parsed || !parsed.nextPrefix) {
    return null;
  }

  const contentBeforeCursor = lineBeforeCursor.slice(parsed.prefixLength);
  const contentAfterSelection = text.slice(safeEnd, lineEnd);

  // Pressing Enter on an empty list marker clears the marker to exit the list cleanly.
  if (!contentBeforeCursor.trim() && !contentAfterSelection.trim()) {
    const nextText = `${text.slice(0, lineStart)}${text.slice(lineEnd)}`;
    return {
      nextText,
      nextCursor: lineStart,
    };
  }

  const beforeCursor = text.slice(0, safeStart);
  const afterSelection = text.slice(safeEnd).replace(/^[ \t]+/, '');
  const insertion = `\n${parsed.nextPrefix}`;
  const nextText = `${beforeCursor}${insertion}${afterSelection}`;
  const nextCursor = beforeCursor.length + insertion.length;

  return {
    nextText,
    nextCursor,
  };
}
