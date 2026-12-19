import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { View } from './canvasGeometry';

const TAU = 40;

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

export interface SmoothView {
  glideTo: (to: (target: View, shown: View) => View) => void;
  stop: () => void;
  panBy: (dx: number, dy: number) => void;
}

export function useSmoothView(
  view: View,
  setView: Dispatch<SetStateAction<View>>
): SmoothView {
  const viewRef = useRef(view);
  const target = useRef<View | null>(null);
  const shown = useRef<View | null>(null);
  const prevT = useRef(0);
  const raf = useRef(0);
  const mine = useRef(new WeakSet<View>());

  useLayoutEffect(() => {
    viewRef.current = view;
    if (target.current && shown.current && !mine.current.has(view)) {
      cancelAnimationFrame(raf.current);
      target.current = null;
      shown.current = null;
    }
  }, [view]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const startLoop = useCallback(() => {
    const loop = (now: number) => {
      const to = target.current;
      const cur = shown.current;
      if (!to || !cur) return;
      const dt = Math.min(48, prevT.current ? now - prevT.current : 16);
      prevT.current = now;
      const k = 1 - Math.exp(-dt / TAU);
      const next: View = {
        zoom: cur.zoom + (to.zoom - cur.zoom) * k,
        x: cur.x + (to.x - cur.x) * k,
        y: cur.y + (to.y - cur.y) * k,
      };
      const done =
        Math.abs(next.zoom - to.zoom) < to.zoom * 0.002 &&
        Math.abs(next.x - to.x) < 0.5 &&
        Math.abs(next.y - to.y) < 0.5;
      const out = done ? to : next;
      shown.current = out;
      viewRef.current = out;
      mine.current.add(out);
      setView(out);
      if (done) {
        target.current = null;
        shown.current = null;
        return;
      }
      raf.current = requestAnimationFrame(loop);
    };
    prevT.current = 0;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(loop);
  }, [setView]);

  const glideTo = useCallback(
    (to: (t: View, shown: View) => View) => {
      const now = shown.current ?? viewRef.current;
      const next = to(target.current ?? now, now);
      if (reducedMotion()) {
        target.current = null;
        shown.current = null;
        viewRef.current = next;
        setView(next);
        return;
      }
      if (!target.current) {
        shown.current = viewRef.current;
        target.current = next;
        startLoop();
        return;
      }
      target.current = next;
    },
    [startLoop, setView]
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      const move = (v: View): View => ({ ...v, x: v.x + dx, y: v.y + dy });
      if (target.current && shown.current) {
        target.current = move(target.current);
        shown.current = move(shown.current);
        mine.current.add(shown.current);
        setView(shown.current);
        return;
      }
      const next = move(viewRef.current);
      viewRef.current = next;
      mine.current.add(next);
      setView(next);
    },
    [setView]
  );

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    target.current = null;
    shown.current = null;
  }, []);

  return { glideTo, panBy, stop };
}
