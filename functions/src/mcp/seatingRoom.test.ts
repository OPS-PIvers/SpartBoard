import { describe, expect, it } from 'vitest';
import {
  expandRoomLayout,
  pruneSeats,
  SeatingRoomProblem,
} from './seatingRoom';

describe('seating chart room_layout', () => {
  it('turns a layout into furniture and a room size', () => {
    const out = expandRoomLayout('seating-chart', {
      room_layout: { layout: 'pods', seats: 28 },
      showPhotos: true,
    });
    const furniture = out?.furniture as { type: string; id: string }[];
    expect(furniture.filter((f) => f.type === 'desk')).toHaveLength(28);
    expect(furniture.filter((f) => f.type === 'teacher-desk')).toHaveLength(1);
    expect(new Set(furniture.map((f) => f.id)).size).toBe(furniture.length);
    expect(typeof (out?.room as { w: unknown }).w).toBe('number');
    expect(out?.showPhotos).toBe(true);
    expect(out).not.toHaveProperty('room_layout');
  });

  it('can leave out the teacher desk', () => {
    const out = expandRoomLayout('seating-chart', {
      room_layout: { layout: 'tables', seats: 8, teacher_desk: false },
    });
    const furniture = out?.furniture as { type: string }[];
    expect(furniture.map((f) => f.type)).toEqual(['table-rect', 'table-rect']);
  });

  it('leaves other settings alone', () => {
    const settings = { gridSize: 20 };
    expect(expandRoomLayout('seating-chart', settings)).toBe(settings);
  });

  it.each([
    [{ layout: 'circle', seats: 10 }, /layout must be one of/],
    [{ layout: 'rows', seats: 0 }, /seats must be/],
    [{ layout: 'rows', seats: 61 }, /seats must be/],
    [{ layout: 'rows', seats: 10, columns: 20 }, /columns must be/],
    [{ layout: 'rows', seats: 10, students: ['A'] }, /has no `students`/],
  ])('refuses %j', (spec, message) => {
    expect(() =>
      expandRoomLayout('seating-chart', { room_layout: spec })
    ).toThrow(message);
  });

  it('refuses room_layout with furniture, or on another widget', () => {
    expect(() =>
      expandRoomLayout('seating-chart', {
        room_layout: { layout: 'rows', seats: 4 },
        furniture: [],
      })
    ).toThrow(SeatingRoomProblem);
    expect(() =>
      expandRoomLayout('clock', { room_layout: { layout: 'rows', seats: 4 } })
    ).toThrow(/only for a Seating widget/);
  });

  it('drops seats on furniture that is gone', () => {
    const out = pruneSeats({
      furniture: [{ id: 'd1' }],
      assignments: { s1: 'd1', s2: 'old' },
      assignmentsByClass: { c1: { s1: 'd1', s3: 'old' } },
    });
    expect(out.assignments).toEqual({ s1: 'd1' });
    expect(out.assignmentsByClass).toEqual({ c1: { s1: 'd1' } });
  });
});

describe('seating chart room_plan', () => {
  it('draws each piece where it is, in feet', () => {
    const out = expandRoomLayout('seating-chart', {
      room_plan: {
        width_ft: 30,
        length_ft: 24,
        front: 'left',
        pieces: [
          { type: 'board', x_ft: 0.5, y_ft: 12, width_ft: 8, rotation: 90 },
          { type: 'table-kidney', x_ft: 25, y_ft: 4, label: 'Small group' },
          { type: 'desk', x_ft: 10, y_ft: 10 },
        ],
      },
    });
    expect(out?.room).toEqual({ w: 1200, h: 960 });
    expect(out?.frontSide).toBe('left');
    const furniture = out?.furniture as {
      type: string;
      x: number;
      y: number;
      width: number;
      height: number;
      rotation: number;
      label?: string;
    }[];
    expect(furniture.map((f) => f.type)).toEqual([
      'board',
      'table-kidney',
      'desk',
    ]);
    expect(furniture[0]).toMatchObject({ width: 320, rotation: 90 });
    expect(furniture[1].label).toBe('Small group');
    expect(furniture[2]).toMatchObject({ x: 350, y: 360 });
    expect(out).not.toHaveProperty('room_plan');
  });

  it.each([
    [{ width_ft: 2, length_ft: 20, pieces: [] }, /width_ft must be/],
    [
      {
        width_ft: 30,
        length_ft: 20,
        pieces: [{ type: 'piano', x_ft: 1, y_ft: 1 }],
      },
      /type must be one of/,
    ],
    [
      {
        width_ft: 30,
        length_ft: 20,
        pieces: [{ type: 'desk', x_ft: 40, y_ft: 1 }],
      },
      /x_ft must be/,
    ],
    [{ width_ft: 30, length_ft: 20, front: 'up', pieces: [] }, /front must be/],
    [
      { width_ft: 30, length_ft: 20, pieces: [], students: [] },
      /has no `students`/,
    ],
  ])('refuses %j', (spec, message) => {
    expect(() =>
      expandRoomLayout('seating-chart', { room_plan: spec })
    ).toThrow(message);
  });

  it('refuses room_plan with furniture or room_layout', () => {
    expect(() =>
      expandRoomLayout('seating-chart', {
        room_plan: { width_ft: 30, length_ft: 20, pieces: [] },
        furniture: [],
      })
    ).toThrow(SeatingRoomProblem);
  });
});

describe('room_plan tables pushed together', () => {
  const plan = (pieces: unknown[]) =>
    expandRoomLayout('seating-chart', {
      room_plan: { width_ft: 30, length_ft: 20, pieces },
    })?.furniture as {
      x: number;
      y: number;
      width: number;
      seats?: number;
    }[];

  it('closes a gap under a foot between tables side by side', () => {
    const [a, b] = plan([
      { type: 'table-rect', x_ft: 5, y_ft: 10 },
      { type: 'table-rect', x_ft: 10, y_ft: 10 },
    ]);
    expect(b.x).toBe(a.x + a.width);
  });

  it('nests flipped trapezoid tables', () => {
    const [a, b] = plan([
      { type: 'table-trapezoid', x_ft: 5, y_ft: 10 },
      { type: 'table-trapezoid', x_ft: 10.2, y_ft: 10, rotation: 180 },
    ]);
    expect(b.x).toBe(a.x + a.width - 52);
  });

  it('leaves an aisle alone', () => {
    const [a, b] = plan([
      { type: 'table-rect', x_ft: 5, y_ft: 10 },
      { type: 'table-rect', x_ft: 12, y_ft: 10 },
    ]);
    expect(b.x - (a.x + a.width)).toBeGreaterThan(40);
  });

  it('keeps the chairs counted at each table', () => {
    expect(
      plan([{ type: 'table-rect', x_ft: 5, y_ft: 5, seats: 2 }])[0].seats
    ).toBe(2);
    expect(() =>
      plan([{ type: 'bookshelf', x_ft: 5, y_ft: 5, seats: 2 }])
    ).toThrow(/seats must be/);
  });
});

describe('room_plan sketch', () => {
  const sketch = (rows: string[], key?: Record<string, unknown>) =>
    expandRoomLayout('seating-chart', {
      room_plan: { width_ft: 25, length_ft: 20, sketch: { rows, key } },
    }) as { furniture: Record<string, number | string>[] };

  it('turns each letter into a piece, with touching letters touching', () => {
    const { furniture } = sketch(['.AB.', '.ACC', '.D..'], {
      A: { seats: 2 },
      D: { type: 'bookshelf' },
    });
    const [a, b, c, d] = furniture;
    expect(a).toMatchObject({
      type: 'table-rect',
      rotation: 90,
      seats: 2,
      width: 200,
      height: 100,
    });
    expect(b).toMatchObject({
      type: 'desk',
      rotation: 0,
      width: 100,
      height: 100,
    });
    expect(c).toMatchObject({
      type: 'table-rect',
      rotation: 0,
      x: 200,
      y: 100,
      width: 200,
      height: 100,
    });
    expect(d).toMatchObject({ type: 'bookshelf' });
    expect(Number(a.x) + Number(a.width) / 2 + Number(a.height) / 2).toBe(c.x);
  });

  it('refuses a letter that is not one rectangle, and a sketch bigger than the room', () => {
    expect(() => sketch(['AA', 'A.'])).toThrow(/isn't one filled rectangle/);
    expect(() => sketch(['.'.repeat(11)])).toThrow(/bigger than/);
    expect(() => sketch(['A-'])).toThrow(/uses "-"/);
    expect(() => sketch(['A'], { Z: {} })).toThrow(/isn't in the sketch/);
  });

  it('keeps listed pieces alongside the sketch', () => {
    const out = expandRoomLayout('seating-chart', {
      room_plan: {
        width_ft: 25,
        length_ft: 20,
        sketch: { rows: ['AA'] },
        pieces: [{ type: 'board', x_ft: 12, y_ft: 0.3 }],
      },
    }) as { furniture: { type: string }[] };
    expect(out.furniture.map((f) => f.type)).toEqual(['table-rect', 'board']);
  });
});

describe('seating chart raw furniture and room', () => {
  const desk = { id: 'd', type: 'desk', x: 0, y: 0, width: 60, height: 40 };

  it('passes pieces and rooms in range through unchanged', () => {
    const settings = {
      furniture: [
        desk,
        { ...desk, x: -40, rotation: 270 },
        { ...desk, rotation: null },
        ...Array.from({ length: 300 }, () => desk),
      ],
      room: { w: 1200, h: 900 },
    };
    expect(expandRoomLayout('seating-chart', settings)).toBe(settings);
    expect(expandRoomLayout('seating-chart', { showPhotos: true })).toEqual({
      showPhotos: true,
    });
  });

  it('refuses pieces or rooms out of range', () => {
    for (const settings of [
      { furniture: [{ ...desk, width: 1e12 }] },
      { furniture: [{ ...desk, x: Infinity }] },
      { furniture: [{ ...desk, y: '5' }] },
      { furniture: [{ ...desk, width: 0 }] },
      { furniture: [{ ...desk, rotation: 720 }] },
      { furniture: ['desk'] },
      { furniture: 'desk' },
      { furniture: Array.from({ length: 2001 }, () => desk) },
      { room: { w: 2401, h: 900 } },
      { room: { w: 1200, h: 100 } },
      { room: null },
    ])
      expect(() => expandRoomLayout('seating-chart', settings)).toThrow(
        SeatingRoomProblem
      );
  });
});
