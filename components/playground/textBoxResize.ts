import type { PieceStyle } from '@/functions/src/shared/sketch/types';

export function rewrapTextStyle(style: PieceStyle | undefined): PieceStyle {
  const next: PieceStyle = { ...style };
  if (next.wrap === 'whitespace-nowrap') delete next.wrap;
  else if (next.wrap === 'whitespace-pre') next.wrap = 'whitespace-pre-wrap';
  if (next.overflow === 'overflow-visible') delete next.overflow;
  return next;
}

const staysOneLine = (style: PieceStyle | undefined) =>
  /(^|\s)truncate(\s|$)/.test(style?.wrap ?? '');

export function measureTextHeight(
  el: HTMLElement,
  w: number,
  style: PieceStyle | undefined
): number {
  const parent = el.parentElement;
  if (!parent || el.offsetWidth <= 0) return 0;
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

export function drawnLinePx(el: Element): number | null {
  const lh = getComputedStyle(el).lineHeight;
  if (!lh.endsWith('px')) return null;
  const px = parseFloat(lh);
  return Number.isFinite(px) && px > 0 ? px : null;
}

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
