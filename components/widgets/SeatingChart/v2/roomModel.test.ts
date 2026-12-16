import { describe, expect, it } from 'vitest';
import type { FurnitureItem } from '@/types';
import {
  groupBox,
  rotateGroup,
  scaleGroup,
  rotationToward,
  alignPieces,
  chartBox,
  MAX_STRETCH,
  minRoomFor,
  orientLayout,
  reshapeRoom,
  roomFor,
  roomShapeOf,
  snapMove,
  stretchChart,
  handleCursor,
  stretchFor,
} from './roomModel';
import { buildRoomLayout, ROOM_LAYOUT_IDS } from './roomLayouts';
import { liveSeats, placeStudent, seatsForClass, seatsPatch } from './seats';

const desk = (id: string, x: number, y: number): FurnitureItem => ({
  id,
  type: 'desk',
  x,
  y,
  width: 100,
  height: 80,
  rotation: 0,
});

describe('room', () => {
  it('keeps a saved room size, and sizes an old chart around its furniture', () => {
    expect(roomFor({ room: { w: 1200, h: 800 } })).toEqual({ w: 1200, h: 800 });
    const old = roomFor({
      furniture: [desk('a', 60, 60), desk('b', 900, 500)],
    });
    expect(old.w).toBeGreaterThanOrEqual(1000);
    expect(old.h).toBeGreaterThanOrEqual(580);
  });

  it('snaps a moved desk to line up with another', () => {
    const others = [desk('b', 300, 100)];
    const out = snapMove({ x: 0, y: 0, w: 100, h: 80 }, 40, 103, others, {
      w: 1000,
      h: 700,
    });
    expect(out.dy).toBe(100);
    expect(out.guides.length).toBeGreaterThan(0);
  });

  it('aligns the selected pieces to the leftmost one', () => {
    const next = alignPieces(
      [desk('a', 50, 0), desk('b', 200, 100), desk('c', 400, 0)],
      new Set(['a', 'b']),
      'left'
    );
    expect(next.map((f) => f.x)).toEqual([50, 50, 400]);
  });
});

describe('layouts', () => {
  it.each(ROOM_LAYOUT_IDS)('%s seats everyone inside the room', (layout) => {
    const { furniture, room } = buildRoomLayout({ layout, seats: 27 });
    const seats = furniture.reduce(
      (n, f) => n + (f.type === 'desk' ? 1 : f.type === 'table-rect' ? 4 : 0),
      0
    );
    expect(seats).toBeGreaterThanOrEqual(27);
    for (const f of furniture) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.width).toBeLessThanOrEqual(room.w);
      expect(f.y + f.height).toBeLessThanOrEqual(room.h);
    }
  });
});

describe('seats per class', () => {
  it('keeps each class on its own seats in the same room', () => {
    let config = { assignments: {}, assignmentsByClass: {} };
    config = { ...config, ...seatsPatch(config, 'p1', { s1: 'a' }) };
    config = { ...config, ...seatsPatch(config, 'p2', { s9: 'b' }) };
    expect(seatsForClass(config, 'p1')).toEqual({ s1: 'a' });
    expect(seatsForClass(config, 'p2')).toEqual({ s9: 'b' });
  });

  it("reads an old chart's shared seats for this class's students only", () => {
    const members = new Map([
      ['p1', new Set(['s1'])],
      ['p2', new Set(['s2'])],
    ]);
    const old = { assignments: { s1: 'a', s2: 'b' } };
    expect(seatsForClass(old, 'p1', members)).toEqual({ s1: 'a' });
    expect(seatsForClass(old, 'p2', members)).toEqual({ s2: 'b' });
  });

  it("keeps the other classes' seats on the first save of an old chart", () => {
    const members = new Map([
      ['p1', new Set(['s1', 's3'])],
      ['p2', new Set(['s2'])],
    ]);
    const old = { assignments: { s1: 'a', s2: 'b' } };
    const out = seatsPatch(old, 'p1', { s1: 'a', s3: 'c' }, members);
    expect(out.assignmentsByClass).toEqual({
      p1: { s1: 'a', s3: 'c' },
      p2: { s2: 'b' },
    });
  });

  it('swaps two students who trade desks', () => {
    const furniture = [desk('a', 0, 0), desk('b', 200, 0)];
    expect(placeStudent({ s1: 'a', s2: 'b' }, 's1', 'b', furniture)).toEqual({
      s1: 'b',
      s2: 'a',
    });
  });

  it('ignores seats on furniture that is gone', () => {
    expect(liveSeats({ s1: 'a', s2: 'x' }, [desk('a', 0, 0)])).toEqual({
      s1: 'a',
    });
  });
});

describe('chart fit', () => {
  const two = [desk('a', 200, 300), desk('b', 600, 300)];
  const room = { w: 1200, h: 900 };

  it('crops to the furniture with room for the front marker', () => {
    const box = chartBox(two, room, 'top');
    expect(box.y).toBe(300 - 44);
    expect(box.x).toBe(200 - 24);
    expect(chartBox(two, room, 'left').x).toBe(200 - 44);
  });

  it('stretches along one axis to fill the frame, within the cap', () => {
    expect(stretchFor({ w: 100, h: 100 }, { w: 200, h: 100 })).toEqual({
      ax: 2,
      ay: 1,
    });
    expect(stretchFor({ w: 100, h: 100 }, { w: 100, h: 1000 }).ay).toBe(
      MAX_STRETCH
    );
    const out = stretchChart(two, { x: 0, y: 0, w: 1000, h: 500 }, 2, 1);
    expect(out.furniture[0].width).toBe(two[0].width);
  });

  it('turns a layout so the front is on the chosen side', () => {
    const turned = orientLayout(two, room, 'left');
    expect(turned.room).toEqual({ w: 900, h: 1200 });
    expect(turned.furniture[0].rotation).toBe(270);
    expect(orientLayout(two, room, 'top').furniture).toBe(two);
  });
});

describe('room shape', () => {
  const rows = buildRoomLayout({ layout: 'rows', seats: 24, columns: 6 });

  it('turns a landscape room portrait without squeezing the furniture', () => {
    expect(roomShapeOf(rows.room)).toBe('landscape');
    const next = reshapeRoom(rows.furniture, rows.room, 'portrait');
    expect(roomShapeOf(next.room)).toBe('portrait');
    const ext = (fs: FurnitureItem[]) => ({
      w:
        Math.max(...fs.map((f) => f.x + f.width)) -
        Math.min(...fs.map((f) => f.x)),
      h:
        Math.max(...fs.map((f) => f.y + f.height)) -
        Math.min(...fs.map((f) => f.y)),
    });
    // Same gaps between pieces, just moved over.
    expect(ext(next.furniture)).toEqual(ext(rows.furniture));
    for (const f of next.furniture) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x + f.width).toBeLessThanOrEqual(next.room.w);
      expect(f.y + f.height).toBeLessThanOrEqual(next.room.h);
    }
  });

  it('never lets the walls be dragged through a piece', () => {
    const min = minRoomFor([desk('a', 900, 600)]);
    expect(min).toEqual({ w: 1000, h: 680 });
  });
});

describe('stretching keeps sizes and pushed-together tables', () => {
  const mk = (type: FurnitureItem['type'], x: number, w = 200, h = 90) => ({
    id: `${type}${x}`,
    type,
    x,
    y: 100,
    width: w,
    height: h,
    rotation: 0,
  });

  it('moves a kidney table without squashing it', () => {
    const out = stretchChart(
      [mk('table-kidney', 0, 200, 110), mk('desk', 600, 100, 80)],
      { x: 0, y: 0, w: 800, h: 400 },
      2,
      1
    );
    expect(out.furniture[0]).toMatchObject({ width: 200, height: 110 });
    expect(out.furniture[1]).toMatchObject({ width: 100, height: 80 });
    expect(out.furniture[1].x - out.furniture[0].x).toBeGreaterThan(600);
  });

  it('keeps joined tables joined', () => {
    const out = stretchChart(
      [mk('table-trapezoid', 0), mk('table-trapezoid', 200)],
      { x: 0, y: 0, w: 800, h: 400 },
      2,
      1
    );
    const [a, b] = out.furniture;
    expect(b.x).toBe(a.x + a.width);
  });
});

describe('resize cursors', () => {
  it('turn with the piece', () => {
    const square = { width: 100, height: 100 };
    expect(handleCursor(1, 0.5, square)).toBe('ew-resize');
    expect(handleCursor(1, 0.5, { ...square, rotation: 90 })).toBe('ns-resize');
    expect(handleCursor(0, 0, square)).toBe('nwse-resize');
    expect(handleCursor(0, 0, { ...square, rotation: 90 })).toBe('nesw-resize');
  });
});

describe('rotate handle below the piece', () => {
  const f = {
    id: 'a',
    type: 'desk',
    x: 0,
    y: 0,
    width: 100,
    height: 80,
    rotation: 0,
  } as FurnitureItem;
  it('reads straight down as 0 and straight up as 180', () => {
    expect(rotationToward(f, 50, 200)).toBe(0);
    expect(rotationToward(f, 50, -100)).toBe(180);
    expect(rotationToward(f, -100, 40)).toBe(90);
  });
});

describe('group resize and rotate', () => {
  const p = (id: string, x: number, y: number, rotation = 0) =>
    ({
      id,
      type: 'desk',
      x,
      y,
      width: 100,
      height: 80,
      rotation,
    }) as FurnitureItem;
  const pair = [p('a', 0, 0), p('b', 100, 0)];

  it('scales evenly from the opposite corner', () => {
    const box = groupBox(pair);
    expect(box).toEqual({ x: 0, y: 0, w: 200, h: 80 });
    const [a, b] = scaleGroup(pair, box, 'se', 200, 80);
    expect(a).toMatchObject({ x: 0, y: 0, width: 200, height: 160 });
    expect(b).toMatchObject({ x: 200, y: 0, width: 200, height: 160 });
  });

  it('never shrinks a piece below the smallest size', () => {
    const out = scaleGroup(pair, groupBox(pair), 'se', -400, -400);
    expect(Math.min(...out.map((f) => f.height))).toBeGreaterThanOrEqual(30);
  });

  it('turns pieces around the group centre', () => {
    const [a, b] = rotateGroup(pair, 100, 40, 90);
    expect(a).toMatchObject({ x: 50, y: -50, rotation: 90 });
    expect(b).toMatchObject({ x: 50, y: 50, rotation: 90 });
  });
});
