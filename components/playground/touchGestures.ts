import { useSyncExternalStore } from 'react';

export const LONG_PRESS_MS = 500;
export const TOUCH_SLOP_PX = 10;
export const dragStartPx = (pointerType: string) =>
  pointerType === 'touch' ? 8 : 3;

export type Point = { x: number; y: number };

export const twoFingers = (
  points: Iterable<Point>
): { mid: Point; spread: number } | null => {
  const [a, b] = [...points];
  if (!a || !b) return null;
  return {
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    spread: Math.hypot(a.x - b.x, a.y - b.y),
  };
};

export const openContextMenuAt = (target: Element, at: Point) =>
  target.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      composed: true,
      button: 2,
      buttons: 0,
      clientX: at.x,
      clientY: at.y,
    })
  );

const query = (q: string) => {
  const subscribe = (cb: () => void) => {
    const m = window.matchMedia?.(q);
    m?.addEventListener('change', cb);
    return () => m?.removeEventListener('change', cb);
  };
  const get = () => window.matchMedia?.(q).matches ?? false;
  return { subscribe, get };
};
const NARROW = query('(max-width: 639px)');
const COARSE = query('(pointer: coarse)');

export const useNarrowScreen = () =>
  useSyncExternalStore(NARROW.subscribe, NARROW.get, () => false);

export const useCoarsePointer = () =>
  useSyncExternalStore(COARSE.subscribe, COARSE.get, () => false);
