// A text Piece resizes like a slide text box: sides re-wrap the words, corners scale them.

import type { PieceStyle } from '@/types/sketch';

/** The text's style once its box is resized by a side: one-line text starts wrapping inside the box. */
export function rewrapTextStyle(style: PieceStyle | undefined): PieceStyle {
  const next: PieceStyle = { ...style };
  if (next.wrap === 'whitespace-nowrap') delete next.wrap;
  else if (next.wrap === 'whitespace-pre') next.wrap = 'whitespace-pre-wrap';
  // Text grows the box to fit, so it no longer needs to spill past it.
  if (next.overflow === 'overflow-visible') delete next.overflow;
  return next;
}

/** True when the text keeps to one line, such as `truncate`, even after a side resize. */
const staysOneLine = (style: PieceStyle | undefined) =>
  /(^|\s)truncate(\s|$)/.test(style?.wrap ?? '');

/** How tall the text in `el` draws at width `w` with `style`, in Piece units. */
export function measureTextHeight(
  el: HTMLElement,
  w: number,
  style: PieceStyle | undefined
): number {
  const parent = el.parentElement;
  if (!parent || el.offsetWidth <= 0) return 0;
  // The drawn size over the layout size is the canvas zoom.
  const scale = el.getBoundingClientRect().width / el.offsetWidth || 1;
  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-piece-id');
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    visibility: 'hidden',
    pointerEvents: 'none',
    width: `${w}px`,
    height: 'auto',
    minHeight: '0px',
    maxHeight: 'none',
    flex: 'none',
  });
  if (!staysOneLine(style) && !/line-clamp/.test(style?.wrap ?? '')) {
    const pre = style?.wrap === 'whitespace-pre-line' ? 'pre-line' : 'pre-wrap';
    clone.style.whiteSpace = pre;
    clone.style.overflowWrap = 'break-word';
  }
  parent.appendChild(clone);
  const h = clone.getBoundingClientRect().height / scale;
  clone.remove();
  return Math.ceil(h);
}

/** The line height drawn in `el` in px, when it is a fixed length. */
export function drawnLinePx(el: Element): number | null {
  const lh = getComputedStyle(el).lineHeight;
  if (!lh.endsWith('px')) return null;
  const px = parseFloat(lh);
  return Number.isFinite(px) && px > 0 ? px : null;
}

/** The drawn font size and fixed line height of each text Piece among `ids`, read from the canvas. */
export function drawnTextSizes(
  body: ParentNode | null,
  ids: readonly string[]
): { fontPx: Map<string, number>; linePx: Map<string, number> } {
  const fontPx = new Map<string, number>();
  const linePx = new Map<string, number>();
  for (const id of ids) {
    const el = body?.querySelector(`[data-piece-id="${CSS.escape(id)}"]`);
    if (!el) continue;
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (Number.isFinite(px) && px > 0) fontPx.set(id, px);
    const lh = drawnLinePx(el);
    if (lh) linePx.set(id, lh);
  }
  return { fontPx, linePx };
}
