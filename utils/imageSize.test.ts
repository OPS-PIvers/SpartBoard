// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blobImageSize, storedImageSize } from './imageSize';
import { blankWrittenCrop } from './paperSheetReader';
import { writtenCropPixelSize } from '@/functions/src/paperWrittenTypes';

afterEach(() => vi.unstubAllGlobals());

describe('picture sizes', () => {
  it('has no size for a picture saved without one', () => {
    expect(storedImageSize({})).toBeUndefined();
    expect(storedImageSize({ width: 100 })).toBeUndefined();
    expect(storedImageSize({ width: 100, height: 0 })).toBeUndefined();
  });

  it('reads a file, and gives nothing when it cannot be decoded', async () => {
    vi.stubGlobal('createImageBitmap', () =>
      Promise.resolve({ width: 640, height: 480, close: () => undefined })
    );
    await expect(blobImageSize(new Blob())).resolves.toEqual({
      width: 640,
      height: 480,
    });
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('bad')));
    await expect(blobImageSize(new Blob())).resolves.toBeUndefined();
  });

  it('matches the size of the handwriting crop the scanner makes', () => {
    const boxes = [
      { x: 10, y: 20, w: 180, h: 42.5 },
      { x: 10, y: 20, w: 170, h: 90 },
    ];
    const crops = boxes.map(blankWrittenCrop);
    expect(writtenCropPixelSize(boxes)).toEqual({
      width: Math.max(...crops.map((c) => c.width)),
      height: crops.reduce((sum, c) => sum + c.height, 0),
    });
  });
});
