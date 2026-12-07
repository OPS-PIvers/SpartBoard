import { describe, expect, it } from 'vitest';
import { createEmptySketch } from '@/utils/sketch';
import type { Sketch, SketchPiece } from '@/types/sketch';
import { addPiece, duplicatePieces, updatePiece } from './sketchOps';
import { dropGroup, floatGroup, selectedAround } from './groupMove';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };
const piece = (s: Sketch, id: string) =>
  s.pieces.find((p) => p.id === id) as SketchPiece;

// A Card (column) holding a title and a row with two buttons, plus a loose box.
const scene = () => {
  let s = createEmptySketch('s', person, 1);
  const f = s.frames[0].id;
  const add = (parent: string | null, at: { x: number; y: number }) => {
    const r = addPiece(s, f, parent, { kind: 'box' }, at);
    s = r.sketch;
    return r.pieceId;
  };
  const card = add(null, { x: 40, y: 40 });
  const title = add(card, { x: 0, y: 0 });
  const row = add(card, { x: 0, y: 40 });
  const b1 = add(row, { x: 0, y: 0 });
  const b2 = add(row, { x: 60, y: 0 });
  const loose = add(null, { x: 400, y: 40 });
  s = updatePiece(s, card, (p) => ({
    ...p,
    layout: { direction: 'column', gap: 'gap-2' },
  }));
  s = updatePiece(s, row, (p) => ({
    ...p,
    layout: { direction: 'row', gap: 'gap-2' },
  }));
  return { s, card, title, row, b1, b2, loose };
};

describe('selectedAround', () => {
  it('finds the selected layer around a deep press', () => {
    const { s, card, b1 } = scene();
    expect(selectedAround(s.pieces, piece(s, b1), [card])).toBe(card);
  });

  it('finds the hit itself when it is selected', () => {
    const { s, b1, loose } = scene();
    expect(selectedAround(s.pieces, piece(s, b1), [loose, b1])).toBe(b1);
  });

  it('is null outside the selection', () => {
    const { s, card, loose } = scene();
    expect(selectedAround(s.pieces, piece(s, loose), [card])).toBeNull();
    expect(selectedAround(s.pieces, piece(s, loose), [])).toBeNull();
  });

  it('picks up a duplicate whole from a press on its inner layer', () => {
    const { s, card, b2 } = scene();
    const dup = duplicatePieces(s, [card]);
    const copyOfB2 = dup.sketch.pieces.find(
      (p) =>
        p.id !== b2 &&
        !s.pieces.some((o) => o.id === p.id) &&
        p.x === piece(s, b2).x &&
        p.y === piece(s, b2).y
    ) as SketchPiece;
    expect(selectedAround(dup.sketch.pieces, copyOfB2, dup.ids)).toBe(
      dup.ids[0]
    );
  });
});

describe('floatGroup and dropGroup', () => {
  const abs = (x: number, y: number) => ({ x, y, w: 50, h: 30 });

  it('lifts only the layers that sit in a row or column', () => {
    const { s, b1, loose } = scene();
    const r = floatGroup(
      s,
      [b1, loose],
      new Map([
        [b1, abs(56, 96)],
        [loose, abs(400, 40)],
      ])
    );
    expect(r.floated).toEqual([b1]);
    expect(piece(r.sketch, b1)).toMatchObject({
      parentId: null,
      x: 56,
      y: 96,
    });
    expect(piece(r.sketch, loose)).toMatchObject({ parentId: null, x: 400 });
  });

  it('keeps a selected parent and child together under the parent', () => {
    const { s, row, b1 } = scene();
    const r = floatGroup(
      s,
      [row, b1],
      new Map([
        [row, abs(56, 96)],
        [b1, abs(56, 96)],
      ])
    );
    expect(r.floated).toEqual([row]);
    expect(piece(r.sketch, b1).parentId).toBe(row);
  });

  it('drops the group back into a row in screen order', () => {
    const { s, row, b1, b2, loose } = scene();
    const lifted = floatGroup(
      s,
      [b1, b2],
      new Map([
        [b1, abs(56, 96)],
        [b2, abs(116, 96)],
      ])
    ).sketch;
    const at = new Map([
      [b2, { x: 10, y: 100 }],
      [b1, { x: 90, y: 100 }],
    ]);
    const next = dropGroup(lifted, [b1, b2], row, at, { index: 0, row: true });
    expect(piece(next, b2)).toMatchObject({ parentId: row, order: 0 });
    expect(piece(next, b1)).toMatchObject({ parentId: row, order: 1 });
    expect(piece(next, loose).parentId).toBeNull();
  });
});
