// Full-window loading mark: two brand-blue squares turn a quarter at a time; their shared square is solid blue with a white hairline.
import React, { useEffect, useRef } from 'react';
import { pieceMarker } from '@/utils/pieceMarker';
import { trackFrameLoader } from '@/utils/learningFrameReady';

export interface PageLoaderProps {
  /** Read aloud; nothing is shown on screen. */
  label?: string;
  /** `dark` for pages on a dark background. */
  tone?: 'light' | 'dark';
  /** Background classes for the window. */
  className?: string;
}

const BEAT_MS = 1500;
const SIZE = 11;
const RADIUS = 3.7;
const BLEED = 0.6;
const r2 = (n: number) => Math.round(n * 100) / 100;
const easeInOut = (x: number) =>
  x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;

const orbit = (ms: number) => {
  const beat = Math.floor(ms / BEAT_MS);
  const p = Math.min(1, (ms % BEAT_MS) / BEAT_MS / 0.6);
  const a = ((45 + 90 * (beat + easeInOut(p))) * Math.PI) / 180;
  const dx = RADIUS * Math.cos(a);
  const dy = RADIUS * Math.sin(a);
  const half = SIZE / 2;
  const [ax, ay, bx, by] = [12 - dx, 12 - dy, 12 + dx, 12 + dy];
  const x1 = Math.max(ax, bx) - half;
  const y1 = Math.max(ay, by) - half;
  return {
    a: { x: r2(ax - half), y: r2(ay - half) },
    b: { x: r2(bx - half), y: r2(by - half) },
    // The red square runs just past the edges so it covers where the outlines cross.
    shared: {
      x: r2(x1 - BLEED),
      y: r2(y1 - BLEED),
      width: r2(Math.max(0, Math.min(ax, bx) + half - x1 + 2 * BLEED)),
      height: r2(Math.max(0, Math.min(ay, by) + half - y1 + 2 * BLEED)),
    },
  };
};

const setBox = (el: SVGRectElement | null, box: Record<string, number>) => {
  if (!el) return;
  for (const [k, v] of Object.entries(box)) el.setAttribute(k, String(v));
};

/** The moving mark alone, for a full-window state that also shows its own messages. */
export const LoaderMark: React.FC<{
  tone?: 'light' | 'dark';
  label?: string;
}> = ({ tone = 'light', label }) => {
  const squareRefs = useRef<(SVGRectElement | null)[]>([]);
  const sharedRef = useRef<SVGRectElement>(null);
  const rest = orbit(0);

  useEffect(() => trackFrameLoader(), []);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const g = orbit(now - start);
      squareRefs.current.forEach((el, i) => setBox(el, i % 2 ? g.b : g.a));
      setBox(sharedRef.current, g.shared);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const dark = tone === 'dark';
  // Both fills first, then both outlines, so neither square hides the other's edge; dark pages skip the fills.
  const squares = dark
    ? ['fill-none stroke-white', 'fill-none stroke-white']
    : [
        'fill-white',
        'fill-white',
        'fill-none stroke-brand-blue-primary',
        'fill-none stroke-brand-blue-primary',
      ];
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-24 animate-pl-appear overflow-visible sm:size-32"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {squares.map((cls, i) => (
        <rect
          key={`${i}-${cls}`}
          ref={(el) => {
            squareRefs.current[i] = el;
          }}
          {...(i % 2 ? rest.b : rest.a)}
          width={SIZE}
          height={SIZE}
          rx={r2(SIZE * 0.24)}
          className={cls}
          strokeWidth="2"
        />
      ))}
      <rect
        ref={sharedRef}
        {...rest.shared}
        rx="1.8"
        className={dark ? 'fill-white' : 'fill-brand-blue-primary stroke-white'}
        strokeWidth={dark ? 0 : 0.8}
        paintOrder="stroke"
      />
    </svg>
  );
};

export const PageLoader: React.FC<PageLoaderProps> = ({
  label = 'Loading',
  tone = 'light',
  className = 'bg-slate-50',
}) => (
  <div
    {...pieceMarker('PageLoader', { tone })}
    role="status"
    aria-label={label}
    className={`flex h-screen h-dvh w-full items-center justify-center ${className}`}
  >
    <LoaderMark tone={tone} />
  </div>
);
