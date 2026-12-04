import { describe, expect, it } from 'vitest';
import { driveFileIdFromUrl, toPageStroke } from './pdfStrokes';

describe('toPageStroke', () => {
  it('stores points and width as fractions of the page width', () => {
    const s = toPageStroke(
      2,
      '#f00',
      4,
      [
        { x: 0, y: 0 },
        { x: 200, y: 600 },
      ],
      400
    );
    expect(s).toEqual({
      page: 2,
      color: '#f00',
      width: 0.01,
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 1.5 },
      ],
    });
  });

  it('lands in the same page spot at any zoom', () => {
    const small = toPageStroke(1, '#000', 4, [{ x: 100, y: 50 }], 400);
    const big = toPageStroke(1, '#000', 8, [{ x: 200, y: 100 }], 800);
    expect(small?.points).toEqual(big?.points);
    expect(small?.width).toEqual(big?.width);
  });

  it('drops near-duplicate points but keeps the last one', () => {
    const s = toPageStroke(
      1,
      '#000',
      4,
      [
        { x: 0, y: 0 },
        { x: 0.5, y: 0 },
        { x: 1, y: 0 },
        { x: 5, y: 0 },
        { x: 5.2, y: 0 },
      ],
      1000
    );
    expect(s?.points.map((p) => p.x)).toEqual([0, 0.005, 0.0052]);
  });

  it('rounds to four decimals', () => {
    const s = toPageStroke(1, '#000', 3, [{ x: 1, y: 1 }], 3);
    expect(s?.points[0]).toEqual({ x: 0.3333, y: 0.3333 });
  });

  it('returns null for an empty stroke or an unmeasured page', () => {
    expect(toPageStroke(1, '#000', 4, [], 400)).toBeNull();
    expect(toPageStroke(1, '#000', 4, [{ x: 1, y: 1 }], 0)).toBeNull();
  });
});

describe('driveFileIdFromUrl', () => {
  it('reads the id from preview, view and open links', () => {
    expect(
      driveFileIdFromUrl('https://drive.google.com/file/d/abc_1-2/preview')
    ).toBe('abc_1-2');
    expect(
      driveFileIdFromUrl('https://drive.google.com/file/d/xyz/view?usp=sharing')
    ).toBe('xyz');
    expect(driveFileIdFromUrl('https://drive.google.com/open?id=q1')).toBe(
      'q1'
    );
  });

  it('returns null for other hosts', () => {
    expect(
      driveFileIdFromUrl(
        'https://firebasestorage.googleapis.com/v0/b/x/o/a.pdf'
      )
    ).toBeNull();
  });
});
