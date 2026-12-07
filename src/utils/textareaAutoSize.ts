const MOBILE_BREAKPOINT_WIDTH = 940;
const MOBILE_BREAKPOINT_HEIGHT = 620;

/**
 * On compact/mobile viewports where the whole page scrolls vertically, expands
 * the textarea smoothly beyond its CSS min-height baseline up to a generous
 * viewport cap so dictation and translations remain readable without cramped
 * 3-line inner scroll boxes. Resets inline sizing on desktop layouts.
 */
export function syncTextareaAutoHeight(el: HTMLTextAreaElement | null): void {
  if (!el || typeof window === 'undefined') return;

  const isCompactViewport =
    window.innerWidth <= MOBILE_BREAKPOINT_WIDTH ||
    window.innerHeight <= MOBILE_BREAKPOINT_HEIGHT;

  if (!isCompactViewport) {
    if (el.style.height) el.style.height = '';
    if (el.style.overflowY) el.style.overflowY = '';
    return;
  }

  // First clear inline height so clientHeight reflects the CSS min-height baseline.
  el.style.height = '';
  const baseHeight = el.clientHeight;

  el.style.height = 'auto';
  const scrollHeight = el.scrollHeight;

  if (scrollHeight <= 0 || scrollHeight <= baseHeight) {
    el.style.height = '';
    el.style.overflowY = '';
    return;
  }

  const maxHeightPx = Math.max(360, Math.round(window.innerHeight * 0.65));
  if (scrollHeight > maxHeightPx) {
    el.style.height = `${maxHeightPx}px`;
    el.style.overflowY = 'auto';
  } else {
    el.style.height = `${scrollHeight}px`;
    el.style.overflowY = 'hidden';
  }
}
