import { describe, expect, it } from 'vitest';
import { createEmptySketch } from '@/utils/sketch';
import type { Sketch, SketchPiece } from '@/types/sketch';
import { addPiece, setPieceLink } from './sketchOps';
import {
  componentFromSelection,
  placeComponent,
  replaceWithComponent,
} from './savedComponents';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };

/** A Frame with a card (box with a title and a button) and a loose divider. */
const seed = () => {
  let s: Sketch = createEmptySketch('s', person, 1);
  const f = s.frames[0].id;
  const add = (
    parent: string | null,
    spec: Parameters<typeof addPiece>[3],
    at: { x: number; y: number }
  ) => {
    const r = addPiece(s, f, parent, spec, at);
    s = r.sketch;
    return r.pieceId;
  };
  const card = add(
    null,
    { kind: 'box', size: { w: 200, h: 100 } },
    { x: 40, y: 60 }
  );
  const title = add(
    card,
    { kind: 'text', text: 'Unit 3', size: { w: 80, h: 20 } },
    { x: 8, y: 8 }
  );
  const button = add(
    card,
    { kind: 'component', component: 'Button' },
    { x: 8, y: 50 }
  );
  const line = add(null, { kind: 'divider' }, { x: 40, y: 200 });
  return { s, f, card, title, button, line };
};
const byId = (s: Sketch, id: string) =>
  s.pieces.find((p) => p.id === id) as SketchPiece;

describe('componentFromSelection', () => {
  it('keeps a box and its inner layers, its corner at 0,0', () => {
    const { s, card } = seed();
    const c = componentFromSelection(s, [card], ' Card ');
    expect(c).toMatchObject({ name: 'Card', w: 200, h: 100 });
    expect(c?.pieces).toHaveLength(3);
    const root = c?.pieces.find((p) => p.id === card);
    expect(root).toMatchObject({
      x: 0,
      y: 0,
      parentId: null,
      frameId: 'component',
    });
  });

  it('groups several layers from the corner of their shared box and drops links', () => {
    const { s: s0, f, card, line } = seed();
    const other = addPiece(s0, f, null, { kind: 'box' }, { x: 0, y: 0 });
    const s = setPieceLink(other.sketch, card, { frameId: 'x', open: 'view' });
    const c = componentFromSelection(s, [line, card], 'Group');
    expect(c).toMatchObject({ w: 200, h: 141 });
    expect(c?.pieces.find((p) => p.id === line)).toMatchObject({
      x: 0,
      y: 140,
    });
    expect(c?.pieces.some((p) => p.link)).toBe(false);
  });

  it('saves a child at its place on the Frame', () => {
    const { s, button } = seed();
    const c = componentFromSelection(s, [button], 'Button');
    expect(c?.pieces).toEqual([
      expect.objectContaining({ id: button, x: 0, y: 0, parentId: null }),
    ]);
  });
});

describe('placeComponent', () => {
  it('adds fresh copies inside a parent and keeps the tree', () => {
    const { s, f, card, line } = seed();
    const c = componentFromSelection(s, [card], 'Card');
    if (!c) throw new Error('no component');
    const r = placeComponent(s, c, f, null, { x: 300, y: 10 });
    expect(r.ids).toHaveLength(1);
    expect(r.sketch.pieces).toHaveLength(s.pieces.length + 3);
    const root = byId(r.sketch, r.ids[0]);
    expect(root).toMatchObject({ x: 300, y: 10, parentId: null, frameId: f });
    expect(root.order).toBe(byId(s, line).order + 1);
    const kids = r.sketch.pieces.filter((p) => p.parentId === root.id);
    expect(kids.map((p) => p.kind)).toEqual(['text', 'component']);
    const ids = r.sketch.pieces.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('replaceWithComponent', () => {
  it('swaps a layer for the component in its place and stacking order', () => {
    const { s, card, line } = seed();
    const c = componentFromSelection(s, [card], 'Card');
    if (!c) throw new Error('no component');
    const before = byId(s, line);
    const r = replaceWithComponent(s, line, c);
    expect(r.sketch.pieces.some((p) => p.id === line)).toBe(false);
    expect(byId(r.sketch, r.ids[0])).toMatchObject({
      x: before.x,
      y: before.y,
      order: before.order,
    });
  });

  it('moves later siblings up so orders stay unique', () => {
    const { s, card, line } = seed();
    const c = componentFromSelection(s, [line], 'Line');
    if (!c) throw new Error('no component');
    const r = replaceWithComponent(s, card, c);
    const top = r.sketch.pieces.filter((p) => p.parentId === null);
    const orders = top.map((p) => p.order);
    expect(new Set(orders).size).toBe(orders.length);
  });
});
