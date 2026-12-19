import { describe, it, expect } from 'vitest';
import {
  generateColumnsLayout,
  generatePodsLayout,
} from './seatingChartLayouts';

const W = 1000;
const H = 700;
const GRID = 10;
const DESK_W = 80;
const DESK_H = 65;

describe('generateColumnsLayout edge cases', () => {
  it('returns [] for negative students or non-positive columns', () => {
    expect(generateColumnsLayout(-3, 4, W, H, GRID)).toEqual([]);
    expect(generateColumnsLayout(10, 0, W, H, GRID)).toEqual([]);
    expect(generateColumnsLayout(10, -2, W, H, GRID)).toEqual([]);
  });

  it('places exactly numStudents desks when students < columns', () => {
    const items = generateColumnsLayout(3, 8, W, H, GRID);
    expect(items).toHaveLength(3);
  });

  it('centers a single column horizontally', () => {
    const items = generateColumnsLayout(4, 1, W, H, GRID);
    const expectedX = Math.round((W / 2 - DESK_W / 2) / GRID) * GRID;
    expect(new Set(items.map((i) => i.x))).toEqual(new Set([expectedX]));
  });

  it('centers a single row vertically', () => {
    const items = generateColumnsLayout(4, 4, W, H, GRID);
    const expectedY = Math.round((H / 2 - DESK_H / 2) / GRID) * GRID;
    expect(new Set(items.map((i) => i.y))).toEqual(new Set([expectedY]));
  });

  it('keeps every desk inside the canvas', () => {
    for (const [n, cols] of [
      [24, 4],
      [30, 6],
      [7, 3],
    ]) {
      for (const i of generateColumnsLayout(n, cols, W, H, GRID)) {
        expect(i.x).toBeGreaterThanOrEqual(0);
        expect(i.y).toBeGreaterThanOrEqual(0);
        expect(i.x).toBeLessThanOrEqual(W - DESK_W);
        expect(i.y).toBeLessThanOrEqual(H - DESK_H);
      }
    }
  });

  it('lays 24 students in 4 columns as 4 distinct x values of 6 desks', () => {
    const items = generateColumnsLayout(24, 4, W, H, GRID);
    const byX = new Map<number, number>();
    items.forEach((i) => byX.set(i.x, (byX.get(i.x) ?? 0) + 1));
    expect(byX.size).toBe(4);
    expect([...byX.values()]).toEqual([6, 6, 6, 6]);
  });
});

describe('generatePodsLayout edge cases', () => {
  it('returns [] for negative students', () => {
    expect(generatePodsLayout(-1, W, H, GRID)).toEqual([]);
  });

  it('puts the remainder desks in the last pod', () => {
    expect(generatePodsLayout(6, W, H, GRID)).toHaveLength(6);
    expect(generatePodsLayout(5, W, H, GRID)).toHaveLength(5);
  });

  it('starts below the header offset and margin', () => {
    const items = generatePodsLayout(8, W, H, GRID);
    expect(Math.min(...items.map((i) => i.y))).toBeGreaterThanOrEqual(70);
  });

  it('falls back to one pod per row on a narrow canvas', () => {
    const items = generatePodsLayout(8, 220, 1200, GRID);
    expect(new Set(items.map((i) => i.x)).size).toBeLessThanOrEqual(2);
    expect(items).toHaveLength(8);
  });
});
