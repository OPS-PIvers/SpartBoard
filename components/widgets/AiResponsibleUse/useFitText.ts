import { useLayoutEffect, useRef } from 'react';

const AI_FIT_MIN_PX = 9;
const AI_FIT_MAX_PX = 72;

export function useFitText(content: string) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return;
    const fit = () => {
      let low = AI_FIT_MIN_PX;
      let high = AI_FIT_MAX_PX;
      while (high - low > 0.5) {
        const mid = (low + high) / 2;
        text.style.fontSize = `${mid}px`;
        const fits =
          text.offsetHeight <= box.clientHeight &&
          text.scrollWidth <= text.clientWidth;
        if (fits) low = mid;
        else high = mid;
      }
      text.style.fontSize = `${low}px`;
    };
    fit();
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [content]);

  return { boxRef, textRef };
}
