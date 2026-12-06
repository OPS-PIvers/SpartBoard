import { describe, expect, it } from 'vitest';
import { createEmptySketch } from '@/utils/sketch';
import type { Sketch, SketchPiece } from '@/types/sketch';
import {
  addInstruction,
  addPiece,
  holdsPieces,
  layerPieces,
  replacePiece,
} from './sketchOps';
import { GALLERY, galleryCategoryFor, galleryTile } from './pieceGallery';
import { contextGroups } from './contextMenuItems';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };
const base = (): Sketch => createEmptySketch('s', person, 1);
const get = (s: Sketch, id: string) =>
  s.pieces.find((p) => p.id === id) as SketchPiece;

const add = (
  s: Sketch,
  spec: Parameters<typeof addPiece>[3],
  parentId: string | null = null,
  at = { x: 10, y: 20 }
) => addPiece(s, s.frames[0].id, parentId, spec, at);

describe('replacePiece', () => {
  it('keeps id, spot, size, name, link and order; takes the tile look', () => {
    let s = base();
    const a = add(s, { kind: 'box' });
    s = a.sketch;
    const b = add(s, {
      kind: 'component',
      component: 'Button',
      props: { variant: 'primary', children: 'Assign' },
    });
    s = b.sketch;
    s = {
      ...s,
      pieces: s.pieces.map((p) =>
        p.id === b.pieceId
          ? {
              ...p,
              x: 40,
              y: 50,
              w: 130,
              h: 40,
              name: 'Assign button',
              link: { frameId: s.frames[0].id, open: 'dialog' },
            }
          : p
      ),
    };
    const before = get(s, b.pieceId);
    const out = replacePiece(s, b.pieceId, {
      kind: 'component',
      component: 'Button',
      props: { variant: 'secondary', children: 'Save' },
    });
    const after = get(out, b.pieceId);
    expect(out.pieces).toHaveLength(s.pieces.length);
    expect(after).toMatchObject({
      id: before.id,
      frameId: before.frameId,
      parentId: before.parentId,
      order: before.order,
      x: 40,
      y: 50,
      w: 130,
      h: 40,
      name: 'Assign button',
      link: before.link,
      kind: 'component',
    });
    // The words stay; the variant comes from the tile.
    expect(after.kind === 'component' && after.props).toMatchObject({
      variant: 'secondary',
      children: 'Assign',
    });
  });

  it('carries words between text and a component label', () => {
    let s = base();
    const t = add(s, { kind: 'text', text: 'Start quiz' });
    s = t.sketch;
    const asButton = replacePiece(s, t.pieceId, {
      kind: 'component',
      component: 'Button',
    });
    const btn = get(asButton, t.pieceId);
    expect(btn.kind === 'component' && btn.props.children).toBe('Start quiz');
    const back = replacePiece(asButton, t.pieceId, {
      kind: 'text',
      text: 'Heading',
    });
    const txt = get(back, t.pieceId);
    expect(txt.kind === 'text' && txt.text).toBe('Start quiz');
    expect(txt.kind === 'text' && txt.copy).toEqual({ source: 'new' });
  });

  it('keeps a text copy key when text becomes another text style', () => {
    let s = base();
    const t = add(s, { kind: 'text', text: 'Results' });
    s = {
      ...t.sketch,
      pieces: t.sketch.pieces.map((p) =>
        p.kind === 'text'
          ? { ...p, copy: { source: 'locale', key: 'quiz.results' } }
          : p
      ),
    };
    const out = get(
      replacePiece(s, t.pieceId, {
        kind: 'text',
        text: 'Title',
        style: { textSize: 'text-xl', weight: 'font-bold' },
      }),
      t.pieceId
    );
    expect(out).toMatchObject({
      kind: 'text',
      text: 'Results',
      copy: { source: 'locale', key: 'quiz.results' },
      style: { textSize: 'text-xl', weight: 'font-bold' },
    });
  });

  it('keeps children in a box that stays a box, moves them out of a leaf', () => {
    let s = base();
    const box = add(s, { kind: 'box' }, null, { x: 100, y: 60 });
    s = box.sketch;
    const kid = add(s, { kind: 'icon', icon: 'Star' }, box.pieceId, {
      x: 8,
      y: 4,
    });
    s = kid.sketch;
    const stillBox = replacePiece(s, box.pieceId, {
      kind: 'box',
      style: { bg: 'bg-slate-50' },
    });
    expect(get(stillBox, kid.pieceId).parentId).toBe(box.pieceId);
    const leaf = replacePiece(s, box.pieceId, {
      kind: 'shape',
      shape: 'ellipse',
    });
    // Inside the box's 1px border, as it was on screen.
    expect(get(leaf, kid.pieceId)).toMatchObject({
      parentId: null,
      x: 109,
      y: 65,
    });
  });

  it('moves flow children out at their laid-out spots, in the box slot', () => {
    let s = base();
    const before = add(s, { kind: 'icon', icon: 'Star' });
    s = before.sketch;
    const box = add(s, { kind: 'box' }, null, { x: 100, y: 60 });
    s = box.sketch;
    const after = add(s, { kind: 'icon', icon: 'Heart' });
    s = after.sketch;
    const k1 = add(s, { kind: 'text', text: 'One' }, box.pieceId, {
      x: 0,
      y: 0,
    });
    s = k1.sketch;
    const k2 = add(s, { kind: 'text', text: 'Two' }, box.pieceId, {
      x: 0,
      y: 0,
    });
    s = k2.sketch;
    s = {
      ...s,
      pieces: s.pieces.map((p) =>
        p.id === box.pieceId
          ? {
              ...p,
              style: { ...p.style, padding: 'p-2' },
              layout: { direction: 'column', gap: 'gap-2' },
            }
          : p
      ),
    };
    const out = replacePiece(s, box.pieceId, {
      kind: 'shape',
      shape: 'ellipse',
    });
    const one = get(out, k1.pieceId);
    const two = get(out, k2.pieceId);
    expect(one).toMatchObject({ parentId: null, x: 109, y: 69 });
    expect(two.y).toBe(69 + one.h + 8);
    const stack = out.pieces
      .filter((p) => p.parentId === null)
      .sort((a, b) => a.order - b.order)
      .map((p) => p.id);
    expect(stack).toEqual([
      before.pieceId,
      box.pieceId,
      k1.pieceId,
      k2.pieceId,
      after.pieceId,
    ]);
  });

  it('leaves notes pointing at the Piece', () => {
    let s = base();
    const p = add(s, { kind: 'icon', icon: 'Star' });
    s = p.sketch;
    s = addInstruction(
      s,
      'note',
      { x: 0, y: 0 },
      {
        frameId: s.frames[0].id,
        pieceId: p.pieceId,
      }
    ).sketch;
    const out = replacePiece(s, p.pieceId, { kind: 'icon', icon: 'Heart' });
    expect(out.instructions[0]).toMatchObject({ pieceId: p.pieceId });
    expect(get(out, p.pieceId)).toMatchObject({ kind: 'icon', icon: 'Heart' });
  });

  it('is a no-op for a missing Piece', () => {
    const s = base();
    expect(replacePiece(s, 'nope', { kind: 'box' })).toBe(s);
  });
});

describe('layerPieces', () => {
  const four = () => {
    let s = base();
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = add(s, { kind: 'box' });
      s = r.sketch;
      ids.push(r.pieceId);
    }
    return { s, ids };
  };
  const order = (s: Sketch, ids: string[]) =>
    [...ids].sort((a, b) => get(s, a).order - get(s, b).order);

  it('brings to front and sends to back, keeping the picks in order', () => {
    const { s, ids } = four();
    const [a, b, c, d] = ids;
    expect(order(layerPieces(s, [a, c], 'front'), ids)).toEqual([b, d, a, c]);
    expect(order(layerPieces(s, [b, d], 'back'), ids)).toEqual([b, d, a, c]);
  });

  it('steps forward and backward by one', () => {
    const { s, ids } = four();
    const [a, b, c, d] = ids;
    expect(order(layerPieces(s, [a], 'forward'), ids)).toEqual([b, a, c, d]);
    expect(order(layerPieces(s, [d], 'backward'), ids)).toEqual([a, b, d, c]);
    expect(layerPieces(s, [d], 'forward')).toBe(s);
    expect(layerPieces(s, [a], 'back')).toBe(s);
  });
});

describe('replace helpers', () => {
  it('only boxes and Cards hold Pieces', () => {
    const s = add(base(), { kind: 'box' }).sketch;
    expect(holdsPieces(s.pieces[0])).toBe(true);
    const t = add(base(), { kind: 'text', text: 'x' }).sketch;
    expect(holdsPieces(t.pieces[0])).toBe(false);
  });

  it('opens the gallery a Piece came from', () => {
    for (const c of GALLERY)
      for (const t of c.tiles) {
        const s = add(base(), t.spec).sketch;
        const cat = galleryCategoryFor(s.pieces[0]);
        const home = GALLERY.find((g) => g.id === cat);
        // The opened gallery offers a look-alike of the same kind.
        expect(
          home?.tiles.some(
            (x) =>
              x.spec.kind === t.spec.kind &&
              (x.spec.kind !== 'component' ||
                (t.spec.kind === 'component' &&
                  x.spec.component === t.spec.component))
          ),
          `${t.id} -> ${cat}`
        ).toBe(true);
      }
    const icon = add(base(), { kind: 'icon', icon: 'Star' }).sketch;
    expect(galleryCategoryFor(icon.pieces[0])).toBe('icons');
    expect(galleryTile('button-icon')).toBeDefined();
  });

  it('menu offers Replace only for one Piece', () => {
    expect(
      contextGroups('pieces', { canReplace: true, canLayer: true })[0]
    ).toEqual(['replace']);
    expect(
      contextGroups('pieces', { canReplace: false, canLayer: true }).flat()
    ).not.toContain('replace');
    expect(
      contextGroups('canvas', { canReplace: false, canLayer: false })
    ).toEqual([['paste']]);
  });
});

describe('paste into a spot', () => {
  it('pastes at the right-clicked point in the right-clicked Frame', async () => {
    const { addFrame, copyPieces, pastePieces } = await import('./sketchOps');
    let s = base();
    const a = add(s, { kind: 'icon', icon: 'Star' }, null, { x: 30, y: 40 });
    s = addFrame(a.sketch, 'blank').sketch;
    const other = s.frames[1].id;
    const clip = copyPieces(s, [a.pieceId]);
    const r = pastePieces(s, clip, 16, {
      frameId: other,
      at: { x: 100, y: 120 },
    });
    expect(r.frameId).toBe(other);
    expect(get(r.sketch, r.ids[0])).toMatchObject({
      frameId: other,
      parentId: null,
      x: 100,
      y: 120,
    });
  });
});
