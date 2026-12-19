import { describe, expect, it } from 'vitest';
import { galleryColumns } from './galleryWidth';

const cols = (w: number) => galleryColumns(w).cols;

describe('galleryColumns', () => {
  it('keeps at least two columns in a narrow gallery', () => {
    expect(cols(200)).toBe(2);
    expect(cols(248)).toBe(2);
  });
  it('adds columns as the gallery widens and fills the width', () => {
    expect(cols(440)).toBeGreaterThanOrEqual(3);
    expect(cols(640)).toBeGreaterThan(cols(440));
    const { cols: n, cellW } = galleryColumns(500);
    expect(n * cellW + (n - 1) * 8).toBeCloseTo(500 - 24);
  });
});
