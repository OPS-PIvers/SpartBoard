import { describe, expect, it } from 'vitest';
import {
  fitWithin,
  looksLikeSvg,
  pictureSize,
  REDRAW_MAX_SIDE,
} from './redraw';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('looksLikeSvg', () => {
  it('knows an SVG with or without an XML header', () => {
    expect(looksLikeSvg(bytes('<svg viewBox="0 0 1 1"/>'))).toBe(true);
    expect(
      looksLikeSvg(
        bytes(
          '<?xml version="1.0"?>\n<!-- made in X -->\n<!DOCTYPE svg>\n<svg>'
        )
      )
    ).toBe(true);
    expect(looksLikeSvg(bytes('<html><svg>'))).toBe(false);
    expect(looksLikeSvg(new Uint8Array([0x42, 0x4d, 0, 0]))).toBe(false);
  });
});

describe('fitWithin', () => {
  it('shrinks the longer side to the limit and keeps the shape', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(1000, 6000)).toEqual({ width: 333, height: 2000 });
    expect(fitWithin(640, 480)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(0, 0).width).toBeLessThanOrEqual(REDRAW_MAX_SIDE);
  });
});

describe('pictureSize', () => {
  const header = (bytes: number[], length = 40) => {
    const b = new Uint8Array(length);
    b.set(bytes);
    return b;
  };

  it('reads PNG, GIF and BMP sizes without decoding', () => {
    const png = header([0x89, 0x50, 0x4e, 0x47]);
    png.set([0, 0, 0x75, 0x30, 0, 0, 0x75, 0x30], 16);
    expect(pictureSize(png)).toEqual({ width: 30000, height: 30000 });
    expect(
      pictureSize(header([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 20, 0]))
    ).toEqual({ width: 10, height: 20 });
    const bmp = header([0x42, 0x4d]);
    bmp.set([0x40, 0x1f, 0, 0], 18);
    bmp.set([0xc0, 0xe0, 0xff, 0xff], 22);
    expect(pictureSize(bmp)).toEqual({ width: 8000, height: 8000 });
  });

  it('finds the JPEG frame past other segments', () => {
    const jpeg = header([
      0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0x01, 0xe0,
      0x02, 0x80,
    ]);
    expect(pictureSize(jpeg)).toEqual({ width: 640, height: 480 });
  });

  it('knows nothing about other bytes', () => {
    expect(pictureSize(header([1, 2, 3]))).toBeNull();
  });
});
