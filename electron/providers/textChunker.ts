export interface TextChunk {
  text: string;
  baseOffset: number;
}

/**
 * Links an optional caller AbortSignal and a timeout into a single AbortSignal.
 */
export function createLinkedAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeout);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/**
 * Splits long text into context-window-safe chunks along paragraph, line,
 * sentence, or word boundaries while preserving exact character offsets.
 */
export function splitTextIntoSemanticChunks(
  text: string,
  maxChunkChars = 2200,
): TextChunk[] {
  if (!text) return [];
  if (text.length <= maxChunkChars) {
    return [{ text, baseOffset: 0 }];
  }

  const chunks: TextChunk[] = [];
  const minSplit = Math.floor(maxChunkChars * 0.4);
  let cursor = 0;

  while (cursor < text.length) {
    if (text.length - cursor <= maxChunkChars) {
      chunks.push({ text: text.slice(cursor), baseOffset: cursor });
      break;
    }

    const windowEnd = cursor + maxChunkChars;
    const slice = text.slice(cursor, windowEnd);
    let splitOffset = -1;

    // 1. Prefer paragraph breaks (\n\n)
    const paraIdx = slice.lastIndexOf('\n\n');
    if (paraIdx >= minSplit) {
      splitOffset = paraIdx + 2;
    }

    // 2. Fall back to single newline (\n)
    if (splitOffset === -1) {
      const lineIdx = slice.lastIndexOf('\n');
      if (lineIdx >= minSplit) {
        splitOffset = lineIdx + 1;
      }
    }

    // 3. Fall back to sentence end (. ! ?) followed by whitespace
    if (splitOffset === -1) {
      const sentenceMatch = [...slice.matchAll(/[.!?]\s+/g)];
      for (let i = sentenceMatch.length - 1; i >= 0; i -= 1) {
        const m = sentenceMatch[i];
        const endPos = (m.index ?? 0) + m[0].length;
        if (endPos >= minSplit) {
          splitOffset = endPos;
          break;
        }
      }
    }

    // 4. Fall back to whitespace boundary
    if (splitOffset === -1) {
      const spaceIdx = slice.lastIndexOf(' ');
      if (spaceIdx >= minSplit) {
        splitOffset = spaceIdx + 1;
      }
    }

    // 5. Hard cut if no boundary exists
    if (splitOffset <= 0) {
      splitOffset = maxChunkChars;
    }

    chunks.push({
      text: text.slice(cursor, cursor + splitOffset),
      baseOffset: cursor,
    });
    cursor += splitOffset;
  }

  return chunks;
}
