import { describe, expect, it } from 'vitest';
import type { SketchPiece } from '@/types/sketch';
import { framesInBox, marqueePick, rectFromPoints } from './marquee';
import type { Rect } from './sketchOps';

const p = (
  id: string,
  parentId: string | null,
  r: Rect,
  order = 0,
  frameId = 'f'
): SketchPiece => ({
  id,
  frameId,
  parentId,
  order,
  kind: 'box',
  ...r,
});

// A card at the top with two rows inside it, and a loose button below.
const pieces: SketchPiece[] = [
  p('card', null, { x: 0, y: 0, w: 200, h: 100 }, 0),
  p('row1', 'card', { x: 10, y: 10, w: 180, h: 30 }, 0),
  p('row2', 'card', { x: 10, y: 50, w: 180, h: 30 }, 1),
  p('button', null, { x: 0, y: 140, w: 80, h: 30 }, 1),
  p('other', null, { x: 0, y: 0, w: 500, h: 500 }, 0, 'g'),
];
// Absolute rects: children here are already in Frame coordinates.
const rects = new Map(pieces.map((x) => [x.id, x as Rect]));
const rectOf = (id: string) => rects.get(id) ?? null;
const pick = (box: Rect) => marqueePick(pieces, 'f', box, rectOf);

describe('marqueePick', () => {
  it('picks a container whole when the box covers it', () => {
    expect(pick({ x: -5, y: -5, w: 300, h: 200 })).toEqual(['card', 'button']);
  });

  it('opens a container the box only crosses and picks the children it touches', () => {
    expect(pick({ x: 20, y: 20, w: 40, h: 40 })).toEqual(['row1', 'row2']);
    expect(pick({ x: 20, y: 60, w: 40, h: 100 })).toEqual(['row2', 'button']);
  });

  it('picks the container itself when the box touches only its padding', () => {
    expect(pick({ x: 192, y: 0, w: 5, h: 5 })).toEqual(['card']);
  });

  it('stays inside one Frame and skips Pieces it cannot measure', () => {
    expect(
      marqueePick(pieces, 'f', { x: 0, y: 130, w: 10, h: 10 }, () => null)
    ).toEqual([]);
    expect(pick({ x: 300, y: 300, w: 10, h: 10 })).toEqual([]);
  });

  it('builds the same box whichever way it is dragged', () => {
    expect(rectFromPoints({ x: 50, y: 10 }, { x: 10, y: 40 })).toEqual({
      x: 10,
      y: 10,
      w: 40,
      h: 30,
    });
  });
});

describe('framesInBox', () => {
  const frames = [
    { id: 'a', x: 0, y: 0, w: 100, h: 100 },
    { id: 'b', x: 200, y: 0, w: 100, h: 100 },
  ];
  it('picks only the Frames the box covers whole', () => {
    expect(framesInBox(frames, { x: -10, y: -10, w: 150, h: 150 })).toEqual([
      'a',
    ]);
    expect(framesInBox(frames, { x: -10, y: -10, w: 400, h: 150 })).toEqual([
      'a',
      'b',
    ]);
    expect(framesInBox(frames, { x: 50, y: 50, w: 400, h: 150 })).toEqual([]);
  });
});
