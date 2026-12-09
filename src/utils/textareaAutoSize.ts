const MOBILE_BREAKPOINT_WIDTH = 940;
const MOBILE_BREAKPOINT_HEIGHT = 620;

/**
 * On compact/mobile viewports where the whole page scrolls vertically, expands
 * the textarea smoothly beyond its CSS min-height baseline up to a generous
 * viewport cap while keeping vertical scrolling (`overflow-y: auto`) active so
 * all lines remain accessible. Resets inline sizing on desktop layouts.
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

  // Always keep vertical scrolling enabled on compact viewports so long text
  // or soft-keyboard resizing never traps lines out of view.
  el.style.overflowY = 'auto';

  if (scrollHeight <= 0 || scrollHeight <= baseHeight) {
    el.style.height = '';
    return;
  }

  const maxHeightPx = Math.max(360, Math.round(window.innerHeight * 0.58));
  el.style.height = `${Math.min(scrollHeight, maxHeightPx)}px`;
}
