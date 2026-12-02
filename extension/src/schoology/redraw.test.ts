import { describe, expect, it } from 'vitest';
import { fitWithin, looksLikeSvg, REDRAW_MAX_SIDE } from './redraw';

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
