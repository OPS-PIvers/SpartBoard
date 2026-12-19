import { describe, expect, it } from 'vitest';
import { getAccessibleAccentText } from './accentText';

const channel = (v: number): number =>
  v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);

const contrastVsWhite = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) =>
    channel(parseInt(hex.slice(i, i + 2), 16) / 255)
  );
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};

describe('getAccessibleAccentText', () => {
  it('keeps an accent that already passes, normalized to #rrggbb', () => {
    expect(getAccessibleAccentText('#000')).toBe('#000000');
  });

  it('returns non-hex input unchanged', () => {
    expect(getAccessibleAccentText('rebeccapurple')).toBe('rebeccapurple');
  });

  it.each(['#0fd2b4', '#3cb4c3', '#3cc3a5', '#4bb4f0', '#5a875a'])(
    'returned %s variant clears 4.5:1 after rounding to 8-bit channels',
    (accent) => {
      const out = getAccessibleAccentText(accent);
      expect(out).toMatch(/^#[0-9a-f]{6}$/);
      expect(contrastVsWhite(out)).toBeGreaterThanOrEqual(4.5);
    }
  );
});
