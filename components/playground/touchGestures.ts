// Finger gestures on the Playground canvas: two-finger pinch and pan, and long-press for the context menu.
import { useSyncExternalStore } from 'react';

/** How long a still finger waits before it opens the context menu. */
export const LONG_PRESS_MS = 500;
/** A finger that wanders further than this is dragging, not pressing. */
export const TOUCH_SLOP_PX = 10;
/** A mouse starts a drag sooner than a finger, which wobbles on a tap. */
export const dragStartPx = (pointerType: string) =>
  pointerType === 'touch' ? 8 : 3;

export type Point = { x: number; y: number };

/** Midpoint and distance of the first two fingers. */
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

/** Opens whatever context menu the element under a long-press listens for, as a right-click would. */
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

/** A phone-width screen: the gallery floats over the canvas and canvas aids fold into one menu. */
export const useNarrowScreen = () =>
  useSyncExternalStore(NARROW.subscribe, NARROW.get, () => false);

/** A finger is the main pointer: bigger handles. */
export const useCoarsePointer = () =>
  useSyncExternalStore(COARSE.subscribe, COARSE.get, () => false);
