import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';
import { type CalloutFit, fitCalloutText } from '../../utils/fitCalloutText';

export const FIT_BODY_VAR = '--gl-fit-body';

function cloneAtWidth(card: HTMLElement, w: number): HTMLElement {
  const clone = card.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-gl-callout');
  clone.removeAttribute('data-gl-previewing');
  clone.removeAttribute('data-testid');
  clone.removeAttribute('role');
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0px',
    top: '0px',
    translate: 'none',
    width: `${w}px`,
    maxWidth: 'none',
    height: 'auto',
    minHeight: '0px',
    maxHeight: 'none',
    animation: 'none',
    transition: 'none',
  });
  card.parentElement?.appendChild(clone);
  return clone;
}

export function measureCalloutFit(
  card: HTMLElement,
  w: number,
  h: number
): CalloutFit {
  const clone = cloneAtWidth(card, w);
  const fit = fitCalloutText({
    boxH: h,
    measure: (px) => {
      clone.style.setProperty(FIT_BODY_VAR, `${px}px`);
      return clone.offsetHeight;
    },
  });
  clone.remove();
  return fit;
}

export function measureCalloutHeight(
  card: HTMLElement,
  w: number,
  bodyPx: number
): number {
  const clone = cloneAtWidth(card, w);
  clone.style.setProperty(FIT_BODY_VAR, `${bodyPx}px`);
  const h = clone.offsetHeight;
  clone.remove();
  return h;
}

export function useFitCalloutText(
  cardRef: RefObject<HTMLElement | null>,
  box: { w: number; h: number } | undefined,
  contentKey: string,
  paused = false
): CalloutFit | null {
  const [fit, setFit] = useState<CalloutFit | null>(null);
  const [fontsVersion, setFontsVersion] = useState(0);

  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts?.addEventListener) return;
    const bump = () => setFontsVersion((v) => v + 1);
    fonts.addEventListener('loadingdone', bump);
    return () => fonts.removeEventListener('loadingdone', bump);
  }, []);
  const w = box?.w ?? 0;
  const h = box?.h ?? 0;

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card?.parentElement || w <= 0 || h <= 0 || paused) return;
    const next = measureCalloutFit(card, w, h);
    setFit((prev) =>
      prev &&
      prev.bodyPx === next.bodyPx &&
      prev.heightPx === next.heightPx &&
      prev.overflow === next.overflow
        ? prev
        : next
    );
  }, [cardRef, w, h, contentKey, paused, fontsVersion]);

  return w > 0 && h > 0 ? fit : null;
}
