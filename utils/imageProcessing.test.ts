import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  removeBackgroundFloodFill,
  trimImageWhitespace,
} from './imageProcessing';

class LoadingImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  width = 4;
  height = 4;
  set src(_value: string) {
    queueMicrotask(() => this.onload?.());
  }
}

describe('imageProcessing canvas read failures', () => {
  beforeEach(() => {
    vi.stubGlobal('Image', LoadingImage);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () =>
        ({
          drawImage: vi.fn(),
          getImageData: () => {
            throw new DOMException('tainted', 'SecurityError');
          },
        }) as unknown as CanvasRenderingContext2D
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const settles = (p: Promise<string>) =>
    Promise.race([
      p.then(
        () => 'resolved',
        () => 'rejected'
      ),
      new Promise<string>((r) => setTimeout(() => r('hung'), 100)),
    ]);

  it('trimImageWhitespace rejects when the canvas cannot be read', async () => {
    expect(await settles(trimImageWhitespace('data:x'))).toBe('rejected');
  });

  it('removeBackgroundFloodFill rejects when the canvas cannot be read', async () => {
    expect(await settles(removeBackgroundFloodFill('data:x'))).toBe('rejected');
  });
});
