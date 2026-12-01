import { describe, expect, it } from 'vitest';
import { lineGrow } from './lineGrow';

describe('lineGrow', () => {
  it('is 0 up to 400px and 1 from 500px', () => {
    expect(lineGrow(200)).toBe(0);
    expect(lineGrow(400)).toBe(0);
    expect(lineGrow(500)).toBe(1);
    expect(lineGrow(900)).toBe(1);
  });

  it('eases between, with no jump at 500px', () => {
    expect(lineGrow(450)).toBe(0.5);
    expect(lineGrow(499)).toBeGreaterThanOrEqual(0.95);
    expect(lineGrow(499)).toBeLessThanOrEqual(1);
  });
});
