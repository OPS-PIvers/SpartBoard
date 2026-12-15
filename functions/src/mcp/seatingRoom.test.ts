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
