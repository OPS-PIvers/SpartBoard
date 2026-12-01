import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBoardFit } from './useBoardFit';

// The board fits once the chip scale reaches the given threshold.
const setup = (fitsAt: (scale: number) => boolean) => {
  const board = document.createElement('div');
  const scale = () =>
    parseFloat(board.style.getPropertyValue('--lc-fit') || '1');
  Object.defineProperty(board, 'clientHeight', { value: 100 });
  Object.defineProperty(board, 'clientWidth', { value: 100 });
  Object.defineProperty(board, 'scrollWidth', { value: 100 });
  Object.defineProperty(board, 'scrollHeight', {
    get: () => (fitsAt(scale()) ? 100 : 200),
  });
  renderHook(() => useBoardFit({ current: board }, 'k'));
  return scale;
};

describe('useBoardFit', () => {
  it('keeps full size when everything already fits', () => {
    expect(setup(() => true)()).toBe(1);
  });

  it('settles on the largest scale that fits', () => {
    const scale = setup((s) => s <= 0.6)();
    expect(scale).toBeLessThanOrEqual(0.6);
    expect(scale).toBeGreaterThan(0.58);
  });

  it('stops at the floor when nothing fits', () => {
    expect(setup(() => false)()).toBe(0.25);
  });
});

describe('useBoardFit resize batching', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('refits once per frame however many resize callbacks arrive', () => {
    let notify: ResizeObserverCallback = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          notify = cb;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      }
    );
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.set(nextFrame, cb);
      return nextFrame++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));

    const board = document.createElement('div');
    for (const key of ['clientHeight', 'clientWidth', 'scrollWidth']) {
      Object.defineProperty(board, key, { value: 100 });
    }
    Object.defineProperty(board, 'scrollHeight', { value: 100 });
    const setProperty = vi.spyOn(board.style, 'setProperty');
    renderHook(() => useBoardFit({ current: board }, 'k'));
    const afterMount = setProperty.mock.calls.length;

    const entry = [{ target: board }] as unknown as ResizeObserverEntry[];
    for (let i = 0; i < 5; i++) notify(entry, {} as ResizeObserver);
    expect(setProperty).toHaveBeenCalledTimes(afterMount);
    expect(frames.size).toBe(1);

    frames.forEach((cb) => cb(0));
    expect(setProperty).toHaveBeenCalledTimes(afterMount + 1);
  });
});
