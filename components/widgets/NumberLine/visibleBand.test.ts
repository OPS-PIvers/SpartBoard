import { describe, expect, it } from 'vitest';
import { visibleBand } from './visibleBand';

const line = { fullHeight: 200, contentTop: 100, contentBottom: 154 };

describe('visibleBand', () => {
  it('draws the whole area when the window is tall enough', () => {
    expect(visibleBand({ ...line, height: 300 })).toEqual({
      top: 0,
      height: 200,
    });
  });

  it('centers the line at full size in a short window', () => {
    const band = visibleBand({ ...line, height: 140 });
    expect(band.height).toBe(140);
    expect(line.contentTop - band.top).toBe(
      band.top + band.height - line.contentBottom
    );
  });

  it('never cuts off the numbers, whatever the height', () => {
    for (const height of [0, 40, 54, 90, 140, 199]) {
      const band = visibleBand({ ...line, height });
      expect(band.top).toBeLessThanOrEqual(line.contentTop);
      expect(band.top + band.height).toBeGreaterThanOrEqual(line.contentBottom);
    }
  });
});
