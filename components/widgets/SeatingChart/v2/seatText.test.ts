import { describe, expect, it } from 'vitest';
import { fitLine, linesAt, occupantLayout } from './seatText';

describe('seat name sizing', () => {
  it('keeps a short name on one line at the largest size', () => {
    expect(fitLine('Kai', 90, 16)).toBe(16);
    expect(linesAt('Kai', 16, 90)).toBe(1);
  });

  it('wraps a long name at hyphens instead of shrinking it to nothing', () => {
    const px = fitLine('Vanderbilt-Oyelaran-Castellanos', 90, 12);
    expect(px).toBeGreaterThanOrEqual(7);
    expect(linesAt('Vanderbilt-Oyelaran-Castellanos', px, 90)).toBe(3);
  });

  it('drops the photo when a long name needs the room', () => {
    const short = occupantLayout(
      { first: 'Kai', last: 'Patel' },
      90,
      70,
      false,
      true
    );
    expect(short.avatar).toBeGreaterThan(16);
    const long = occupantLayout(
      {
        first: 'Maximiliana-Josephine',
        last: 'Vanderbilt-Oyelaran-Castellanos',
      },
      90,
      70,
      false,
      true
    );
    expect(long.avatar).toBe(0);
    const wide = occupantLayout(
      { first: 'Kai', last: 'Patel' },
      180,
      80,
      false,
      true
    );
    expect(wide.row).toBe(true);
    expect(wide.avatar).toBeGreaterThan(short.avatar);
  });

  it('never shows a photo when photos are off', () => {
    expect(
      occupantLayout({ first: 'Kai', last: 'Patel' }, 90, 70, false, false)
        .avatar
    ).toBe(0);
  });
});
