import { useLayoutEffect, useRef } from 'react';

const MIN_PX = 14;
// Largest text as a share of the card face's height, before the widget's text size setting.
const MAX_HEIGHT_SHARE = 0.3;

const fits = (face: HTMLElement, text: HTMLElement): boolean =>
  face.scrollHeight <= face.clientHeight + 1 &&
  text.scrollWidth <= text.clientWidth + 1;

/** Sizes a card face's text to the largest font that fits the face without scrolling. */
export const fitCardText = (face: HTMLElement, text: HTMLElement): void => {
  const scale =
    parseFloat(
      getComputedStyle(face).getPropertyValue('--widget-text-scale')
    ) || 1;
  const max = Math.max(MIN_PX, face.clientHeight * MAX_HEIGHT_SHARE * scale);
  text.style.overflowWrap = 'normal';
  let lo = MIN_PX;
  let hi = max;
  text.style.fontSize = `${hi}px`;
  if (!fits(face, text)) {
    for (let step = 0; step < 14 && hi - lo > 0.5; step += 1) {
      const mid = (lo + hi) / 2;
      text.style.fontSize = `${mid}px`;
      if (fits(face, text)) lo = mid;
      else hi = mid;
    }
    text.style.fontSize = `${lo}px`;
  }
  // A word too long for the card even at the smallest size wraps mid-word instead of clipping.
  if (!fits(face, text)) text.style.overflowWrap = 'anywhere';
};

/** Keeps a card face's text at the largest size that fits as the widget resizes. */
export const useFitCardText = (enabled: boolean, contentKey: string) => {
  const faceRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const face = faceRef.current;
    const text = textRef.current;
    if (!enabled || !face || !text) return;
    let frame = 0;
    const run = (): void => fitCardText(face, text);
    run();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(run);
    });
    observer.observe(face);
    // The text's column also grows when a card picture finishes loading.
    if (text.parentElement) observer.observe(text.parentElement);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [enabled, contentKey]);
  return { faceRef, textRef };
};
