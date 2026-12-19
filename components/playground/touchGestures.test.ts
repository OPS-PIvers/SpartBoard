import { describe, expect, it, vi } from 'vitest';
import { dragStartPx, openContextMenuAt, twoFingers } from './touchGestures';

describe('twoFingers', () => {
  it('needs two points', () => {
    expect(twoFingers([{ x: 1, y: 1 }])).toBeNull();
  });
  it('gives the midpoint and the distance', () => {
    expect(
      twoFingers([
        { x: 0, y: 0 },
        { x: 6, y: 8 },
      ])
    ).toEqual({ mid: { x: 3, y: 4 }, spread: 10 });
  });
});

describe('dragStartPx', () => {
  it('lets a finger wobble more than a mouse before a drag starts', () => {
    expect(dragStartPx('touch')).toBeGreaterThan(dragStartPx('mouse'));
  });
});

describe('openContextMenuAt', () => {
  it('fires a bubbling contextmenu at the press point', () => {
    const parent = document.createElement('div');
    const child = document.createElement('span');
    parent.append(child);
    const seen = vi.fn((e: MouseEvent) => [e.clientX, e.clientY]);
    parent.addEventListener('contextmenu', seen);
    openContextMenuAt(child, { x: 12, y: 34 });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.results[0].value).toEqual([12, 34]);
  });
});
