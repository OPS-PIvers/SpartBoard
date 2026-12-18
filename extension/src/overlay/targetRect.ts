import type {} from '../playback/frameScript';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { OverlayRect } from './overlayState';
import { benchMark } from '../bench';

export const GLIDE_MS = 240;
export const HOLD_MS = 600;
const FRAME_MS = 1000 / 60;
const VIEW_MARGIN = 24;

const same = (a: OverlayRect | null, b: OverlayRect | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);

const easeOut = (t: number) => 1 - (1 - t) ** 3;

const mix = (a: OverlayRect, b: OverlayRect, t: number): OverlayRect => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  width: a.width + (b.width - a.width) * t,
  height: a.height + (b.height - a.height) * t,
});

const reducedMotion = (view: Window) =>
  view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

export const sharedTarget = () => globalThis.__sbWebTourFrame?.target ?? null;

export interface TrackedTarget {
  rect: OverlayRect | null;
  token: string | null;
}

const NONE: TrackedTarget = { rect: null, token: null };

function boxOf(el: Element | null): OverlayRect | null {
  if (!el?.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

function boxOfAll(
  el: Element | null,
  els: readonly Element[]
): OverlayRect | null {
  const view = el?.ownerDocument.defaultView;
  const boxes = els.flatMap((one) => {
    const b = boxOf(one);
    if (!b || !view) return [];
    const seen =
      b.y + b.height > 0 &&
      b.y < view.innerHeight &&
      b.x + b.width > 0 &&
      b.x < view.innerWidth;
    return seen ? [b] : [];
  });
  if (boxes.length === 0) return boxOf(el);
  const left = Math.min(...boxes.map((b) => b.x));
  const top = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function inView(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  if (!view) return true;
  const r = el.getBoundingClientRect();
  if (
    r.top < VIEW_MARGIN ||
    r.left < 0 ||
    r.bottom > view.innerHeight - VIEW_MARGIN ||
    r.right > view.innerWidth
  )
    return false;
  for (let up = el.parentElement; up; up = up.parentElement) {
    const style = view.getComputedStyle(up);
    if (style.overflowX === 'visible' && style.overflowY === 'visible')
      continue;
    const c = up.getBoundingClientRect();
    if (
      r.top < c.top ||
      r.left < c.left ||
      r.bottom > c.bottom ||
      r.right > c.right
    )
      return false;
  }
  return true;
}

function reveal(el: Element) {
  const view = el.ownerDocument.defaultView;
  if (!view || inView(el)) return;
  el.scrollIntoView({
    block: 'center',
    inline: 'nearest',
    behavior: reducedMotion(view) ? 'auto' : 'smooth',
  });
}

export function useTargetRect(active: boolean): TrackedTarget {
  const [tracked, setTracked] = useState<TrackedTarget>(NONE);
  const drawn = useRef<TrackedTarget>(NONE);
  useEffect(() => {
    const draw = (rect: OverlayRect | null, token: string | null) => {
      const was = drawn.current;
      if (same(rect, was.rect) && token === was.token) return;
      drawn.current = { rect, token };
      if (!same(rect, was.rect)) benchMark('rect', { rect });
      const next = drawn.current;
      flushSync(() => setTracked(next));
    };
    drawn.current = NONE;
    if (!active) return;
    let raf = 0;
    let el: Element | null = null;
    let els: readonly Element[] = [];
    let token: string | null = null;
    let from: OverlayRect | null = null;
    let start = 0;
    let missingSince = 0;
    const step = (now: number) => {
      const current = sharedTarget();
      if ((current?.el ?? null) !== el) {
        el = current?.el ?? null;
        from = drawn.current.rect;
        start = now - FRAME_MS;
        if (el) reveal(el);
      }
      if (current) token = current.token;
      els = current && current.el === el ? (current.els ?? []) : el ? els : [];
      const live = els.length > 1 ? boxOfAll(el, els) : boxOf(el);
      if (live) missingSince = 0;
      else if (!missingSince) missingSince = now;
      const held = now - missingSince < HOLD_MS;
      let next = live ?? (held ? drawn.current.rect : null);
      if (live && from && !reducedMotion(window)) {
        const t = (now - start) / GLIDE_MS;
        if (t < 1) next = mix(from, live, easeOut(t));
      }
      draw(next, next ? token : null);
    };
    const tick = (now: number) => {
      step(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const shared = (globalThis.__sbWebTourFrame ??= { target: null });
    const onTarget = () => step(performance.now());
    shared.onTarget = onTarget;
    return () => {
      if (shared.onTarget === onTarget) delete shared.onTarget;
      cancelAnimationFrame(raf);
      setTracked(NONE);
    };
  }, [active]);
  return active ? tracked : NONE;
}
