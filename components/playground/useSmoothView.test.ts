import { act, renderHook } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toCanvas, zoomAt, type View } from './canvasGeometry';
import { useSmoothView } from './useSmoothView';

const setup = () =>
  renderHook(() => {
    const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
    return { view, ...useSmoothView(view, setView) };
  });

const settle = () =>
  act(() => {
    for (let i = 0; i < 60; i++) vi.advanceTimersByTime(16);
  });

describe('useSmoothView', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout'],
    });
  });
  afterEach(() => vi.useRealTimers());

  it('zooms around the pointer after a pan that follows a finished glide', () => {
    const { result } = setup();
    act(() => result.current.glideTo((v) => zoomAt(v, 2, 100, 100)));
    settle();
    act(() => result.current.panBy(-500, 0));
    const before = toCanvas(result.current.view, 300, 200);
    act(() => result.current.glideTo((v) => zoomAt(v, 3, 300, 200)));
    settle();
    const after = toCanvas(result.current.view, 300, 200);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
  });

  it('starts a zoom from a pan made in the same frame', () => {
    const { result } = setup();
    act(() => {
      result.current.panBy(-200, -50);
      result.current.glideTo((v) => zoomAt(v, 2, 0, 0));
    });
    settle();
    expect(result.current.view).toEqual({ x: -400, y: -100, zoom: 2 });
  });

  const wheel =
    (p: { x: number; y: number }, k: number) => (t: View, now: View) =>
      zoomAt(now, t.zoom * k, p.x, p.y);
  const frames = (n: number) =>
    act(() => {
      for (let i = 0; i < n; i++) vi.advanceTimersByTime(16);
    });

  it('keeps the point under the pointer when a pan lands mid-glide', () => {
    const { result } = setup();
    const p = { x: 300, y: 200 };
    act(() => result.current.glideTo(wheel(p, 2)));
    frames(2);
    act(() => result.current.panBy(-100, 0));
    const before = toCanvas(result.current.view, p.x, p.y);
    act(() => result.current.glideTo(wheel(p, 1.1)));
    settle();
    const after = toCanvas(result.current.view, p.x, p.y);
    expect(after.x).toBeCloseTo(before.x, 1);
    expect(after.y).toBeCloseTo(before.y, 1);
  });

  it('anchors a notch on the new pointer spot when the pointer moves mid-glide', () => {
    const { result } = setup();
    act(() => result.current.glideTo(wheel({ x: 0, y: 0 }, 2)));
    frames(2);
    const p = { x: 400, y: 300 };
    const before = toCanvas(result.current.view, p.x, p.y);
    act(() => result.current.glideTo(wheel(p, 1.1)));
    settle();
    const after = toCanvas(result.current.view, p.x, p.y);
    expect(after.x).toBeCloseTo(before.x, 1);
    expect(after.y).toBeCloseTo(before.y, 1);
  });

  it('stop leaves the view where it is on screen', () => {
    const { result } = setup();
    act(() => result.current.glideTo((v) => zoomAt(v, 3, 0, 0)));
    frames(2);
    const mid = result.current.view;
    act(() => result.current.stop());
    settle();
    expect(result.current.view).toBe(mid);
  });
});
