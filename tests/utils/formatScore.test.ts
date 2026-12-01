import { describe, expect, it } from 'vitest';
import { formatScore, roundScore } from '@/utils/formatScore';

describe('formatScore', () => {
  it('keeps whole numbers whole', () => {
    expect(formatScore(17)).toBe('17');
    expect(formatScore(0)).toBe('0');
  });

  it('shows up to two decimals with trailing zeros dropped', () => {
    expect(formatScore(8.5)).toBe('8.5');
    expect(formatScore(12.75)).toBe('12.75');
    expect(formatScore(3.3333)).toBe('3.33');
    expect(formatScore(9.5000001)).toBe('9.5');
  });

  it('rounds half up at the third decimal', () => {
    expect(roundScore(1.005)).toBe(1.01);
    expect(roundScore(2.675)).toBe(2.68);
  });
});
