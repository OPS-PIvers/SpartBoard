import React, { useEffect, useLayoutEffect, useState } from 'react';

// A run of underscores becomes one clean blank to write on.
export const withBlanks = (text: string): React.ReactNode[] =>
  text
    .split(/(_{2,})/)
    .map((part, i) =>
      /^_{2,}$/.test(part) ? (
        <span
          key={i}
          aria-hidden="true"
          className="inline-block border-b-[0.1em] border-slate-600"
          style={{ width: '3.5em', transform: 'translateY(0.1em)' }}
        />
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );

export const useSize = () => {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, size] as const;
};

/** The largest text size, in px, at which the list fits its box with no scrolling. */
const fitFontPx = (box: HTMLElement, list: HTMLElement) => {
  const original = list.style.fontSize;
  const fits = (n: number) => {
    list.style.fontSize = `${n}px`;
    return (
      list.offsetHeight <= box.clientHeight &&
      list.scrollWidth <= box.clientWidth
    );
  };
  let lo = 8;
  let hi = Math.max(lo, Math.min(box.clientHeight * 0.3, 96));
  if (!fits(hi)) {
    while (hi - lo > 0.5) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid;
      else hi = mid;
    }
  } else lo = hi;
  list.style.fontSize = original;
  return lo;
};

export const useFitFont = (
  box: HTMLElement | null,
  list: HTMLElement | null,
  key: string
) => {
  const [px, setPx] = useState(16);
  useEffect(() => {
    if (!box || !list) return;
    const observer = new ResizeObserver(() => setPx(fitFontPx(box, list)));
    observer.observe(box);
    return () => observer.disconnect();
  }, [box, list, key]);
  return px;
};
