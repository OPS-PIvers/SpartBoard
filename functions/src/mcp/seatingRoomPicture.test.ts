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
