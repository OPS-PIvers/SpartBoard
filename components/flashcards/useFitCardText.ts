import { useLayoutEffect, useRef } from 'react';

const MIN_PX = 14;
const MAX_HEIGHT_SHARE = 0.3;

const fits = (face: HTMLElement, text: HTMLElement): boolean =>
  face.scrollHeight <= face.clientHeight + 1 &&
  text.scrollWidth <= text.clientWidth + 1;

const textScale = (face: HTMLElement): number =>
  parseFloat(getComputedStyle(face).getPropertyValue('--widget-text-scale')) ||
  1;

export const fitCardText = (
  face: HTMLElement,
  text: HTMLElement,
  zoom = 1
): void => {
  const scale = textScale(face);
  const max = Math.max(
    MIN_PX,
    face.clientHeight * MAX_HEIGHT_SHARE * scale * Math.max(zoom, 1)
  );
  text.style.overflowWrap = 'normal';
  let fitted = max;
  text.style.fontSize = `${max}px`;
  if (!fits(face, text)) {
    let lo = MIN_PX;
    let hi = max;
    for (let step = 0; step < 14 && hi - lo > 0.5; step += 1) {
      const mid = (lo + hi) / 2;
      text.style.fontSize = `${mid}px`;
      if (fits(face, text)) lo = mid;
      else hi = mid;
    }
    fitted = lo * Math.min(scale, 1);
  }
  text.style.fontSize = `${Math.max(MIN_PX, fitted * Math.min(zoom, 1))}px`;
  if (!fits(face, text)) text.style.overflowWrap = 'anywhere';
};

export const useFitCardText = (
  enabled: boolean,
  contentKey: string,
  zoom = 1
) => {
  const faceRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const face = faceRef.current;
    const text = textRef.current;
    if (!enabled || !face || !text) return;
    let frame = 0;
    let cancelled = false;
    let lastFit = '';
    const fitKey = (): string =>
      [
        face.clientWidth,
        face.clientHeight,
        textScale(face),
        ...Array.from(face.querySelectorAll('img'), (img) => img.offsetHeight),
      ].join(':');
    const run = (force = false): void => {
      const key = fitKey();
      if (!force && key === lastFit) return;
      lastFit = key;
      fitCardText(face, text, zoom);
    };
    run(true);
    void document.fonts?.ready.then(() => {
      if (!cancelled) run(true);
    });
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
      };
    }
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => run());
    });
    observer.observe(face);
    if (text.parentElement) observer.observe(text.parentElement);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [enabled, contentKey, zoom]);
  return { faceRef, textRef };
};
