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
});
