import { describe, expect, it } from 'vitest';
import { checkRoom, renderRoomPicture } from './seatingRoomPicture';

const piece = (type: string, x: number, y: number, extra = {}) => ({
  type,
  x,
  y,
  width: 180,
  height: 90,
  rotation: 0,
  ...extra,
});

describe('seating room picture', () => {
  it('draws a png and counts every chair', () => {
    const out = renderRoomPicture({
      name: 'Room 204',
      room: { w: 1200, h: 800 },
      furniture: [
        piece('table-rect', 100, 100, { seats: 2 }),
        piece('table-trapezoid', 400, 100),
        piece('bookshelf', 800, 20),
      ],
    });
    expect(out.png.subarray(1, 4).toString()).toBe('PNG');
    expect(out.seats).toBe(5);
  });

  it('names overlaps and tables almost touching', () => {
    const check = checkRoom(
      [
        piece('table-rect', 100, 100),
        piece('table-rect', 290, 100),
        piece('desk', 120, 120, { width: 100, height: 80 }),
        piece('window', 0, 0),
      ],
      { w: 1200, h: 800 }
    );
    expect(check).toContain('Pieces 1 and 3 overlap.');
    expect(
      check.some((l) => l.startsWith('Pieces 1 and 2 are 0.3 ft apart'))
    ).toBe(true);
    expect(check.join(' ')).not.toMatch(/Pieces \d and 4/);
  });
});

describe('seating room picture with broken geometry', () => {
  const timed = (fn: () => unknown) => {
    const start = performance.now();
    fn();
    return performance.now() - start;
  };

  it('draws huge, negative and non-numeric pieces quickly', () => {
    const ms = timed(() => {
      const out = renderRoomPicture({
        name: 'Room 9',
        room: { w: 1, h: 1 },
        furniture: [
          piece('table-rect', 0, 0, { width: 1e12, height: 1e12 }),
          piece('table-round', -1e15, 1e15, { width: 1e9, height: 3 }),
          piece('table-kidney', 10, 10, { width: Infinity, height: NaN }),
          piece('desk', 10, 10, { rotation: 1e300, width: 5e8 }),
          piece('rug', Number.MAX_VALUE, -Number.MAX_VALUE),
          piece('table-rect', 0, 0, { x: 'far', width: null }),
        ],
      });
      expect(out.png.subarray(1, 4).toString()).toBe('PNG');
    });
    expect(ms).toBeLessThan(2000);
  });

  it('draws a saved room whose size is missing', () => {
    const out = renderRoomPicture({
      name: 'Room 9',
      room: undefined as unknown as { w: number; h: number },
      furniture: [piece('desk', 10, 10)],
    });
    expect(out.png.subarray(1, 4).toString()).toBe('PNG');
  });
});
