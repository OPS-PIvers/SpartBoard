import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PopcornBallsView } from '@/components/widgets/SoundWidget/components/PopcornBallsView';

let resizeCallback: ResizeObserverCallback | null = null;
let disconnectSpy: ReturnType<typeof vi.fn> | null = null;
let rafSpy: ReturnType<typeof vi.spyOn>;
let cancelSpy: ReturnType<typeof vi.spyOn>;

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(cb: ResizeObserverCallback) {
    resizeCallback = cb;
    disconnectSpy = this.disconnect;
  }
}

function emitResize(target: Element, width: number, height: number): void {
  act(() => {
    resizeCallback?.(
      [
        {
          target,
          contentRect: { width, height } as DOMRectReadOnly,
        } as ResizeObserverEntry,
      ],
      {} as ResizeObserver
    );
  });
}

describe('PopcornBallsView', () => {
  beforeEach(() => {
    resizeCallback = null;
    disconnectSpy = null;
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation(() => 1);
    cancelSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sizes the canvas from its measured container, not from props', () => {
    const { container } = render(<PopcornBallsView volume={50} />);
    const canvas = container.querySelector('canvas');
    expect(canvas).toBeInTheDocument();
    expect(canvas).toHaveAttribute('width', '0');
    expect(canvas).toHaveAttribute('height', '0');

    const measured = container.querySelector('div');
    emitResize(measured as Element, 400, 300);

    expect(canvas).toHaveAttribute('width', '400');
    expect(canvas).toHaveAttribute('height', '300');
  });

  it('starts animation once measured and stops it on unmount', () => {
    const { container, unmount } = render(<PopcornBallsView volume={50} />);
    expect(rafSpy).not.toHaveBeenCalled();

    const measured = container.querySelector('div');
    emitResize(measured as Element, 400, 300);

    expect(rafSpy).toHaveBeenCalled();
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
    expect(disconnectSpy).toHaveBeenCalled();
  });
});
