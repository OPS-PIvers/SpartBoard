import { describe, expect, it } from 'vitest';
import { createEmptySketch } from '@/utils/sketch';
import type { Sketch, SketchPiece } from '@/types/sketch';
import {
  addFrame,
  addInstruction,
  addPiece,
  alignPieces,
  borderPx,
  distributePieces,
  duplicateFrame,
  duplicatePieces,
  nudgePieces,
  refitRect,
  removeFrame,
  removePieces,
  reorderPiece,
  reparentPiece,
  resizeFrame,
} from './sketchOps';
import { measureMarks } from './measure';
import { shellZones } from './shells';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };
const base = (): Sketch => createEmptySketch('s', person, 1);
const frameId = (s: Sketch) => s.frames[0].id;
const piece = (s: Sketch, id: string) =>
  s.pieces.find((p) => p.id === id) as SketchPiece;

const withBoxes = (n: number) => {
  let s = base();
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = addPiece(
      s,
      frameId(s),
      null,
      { kind: 'box' },
      { x: i * 50, y: i * 10 }
    );
    s = r.sketch;
    ids.push(r.pieceId);
  }
  return { s, ids };
};

describe('frames', () => {
  it('adds a Frame to the right and keeps the first chosen', () => {
    const s = base();
    const { sketch, frameId: id } = addFrame(s, 'library');
    const f = sketch.frames.find((x) => x.id === id);
    expect(f).toMatchObject({
      x: 480,
      w: 1180,
      h: 700,
      content: { kind: 'shell', shell: 'library' },
    });
    expect(sketch.chosenFrameId).toBe(frameId(s));
  });

  it('duplicates a Frame with fresh piece ids and nested parents', () => {
    const { s: s0, ids } = withBoxes(1);
    let s = s0;
    s = addPiece(
      s,
      frameId(s),
      ids[0],
      { kind: 'text', text: 'Hi' },
      { x: 4, y: 4 }
    ).sketch;
    const r = duplicateFrame(s, frameId(s));
    const copies = r.sketch.pieces.filter((p) => p.frameId === r.frameId);
    expect(copies).toHaveLength(2);
    const box = copies.find((p) => p.kind === 'box') as SketchPiece;
    expect(copies.find((p) => p.kind === 'text')?.parentId).toBe(box.id);
    expect(box.id).not.toBe(ids[0]);
  });

  it('removes a Frame, its Pieces and its Instruction links', () => {
    let { s } = withBoxes(2);
    s = addInstruction(
      s,
      'note',
      { x: 0, y: 0 },
      { frameId: frameId(s) }
    ).sketch;
    const next = removeFrame(s, frameId(s));
    expect(next.frames).toHaveLength(0);
    expect(next.pieces).toHaveLength(0);
    expect(next.instructions[0].frameId).toBeUndefined();
    expect(next.chosenFrameId).toBeUndefined();
  });

  it('records each size designed at once and refits Pieces by pins', () => {
    const { s: s0, ids } = withBoxes(2);
    let s = s0;
    s = {
      ...s,
      pieces: s.pieces.map((p) =>
        p.id === ids[1] ? { ...p, pins: { left: true, right: true } } : p
      ),
    };
    const next = resizeFrame(
      s,
      frameId(s),
      { x: 0, y: 0, w: 800, h: 300 },
      true
    );
    expect(next.frames[0].sizesDesignedAt).toEqual([
      { w: 400, h: 300 },
      { w: 800, h: 300 },
    ]);
    expect(piece(next, ids[0])).toMatchObject({ x: 0, w: 320 });
    expect(piece(next, ids[1])).toMatchObject({ x: 50, w: 560 });
  });
});

describe('refitRect', () => {
  const r = { x: 10, y: 10, w: 100, h: 50 };
  it('keeps the right edge when pinned right', () => {
    expect(
      refitRect(r, { right: true }, { w: 400, h: 300 }, { w: 500, h: 300 })
    ).toMatchObject({ x: 110, w: 100 });
  });
  it('keeps the left edge when pinned left', () => {
    expect(
      refitRect(r, { left: true }, { w: 400, h: 300 }, { w: 500, h: 300 })
    ).toMatchObject({ x: 10, w: 100 });
  });
});

describe('pieces', () => {
  it('reparents keeping the screen position and refuses a cycle', () => {
    const { s: s0, ids } = withBoxes(2);
    let s = s0;
    s = reparentPiece(s, ids[1], ids[0], { x: 70, y: 20 });
    expect(piece(s, ids[1])).toMatchObject({ parentId: ids[0], x: 70, y: 20 });
    expect(reparentPiece(s, ids[0], ids[1], { x: 0, y: 0 })).toBe(s);
  });

  it('removes a Piece with its children', () => {
    const { s: s0, ids } = withBoxes(2);
    let s = s0;
    s = reparentPiece(s, ids[1], ids[0], { x: 0, y: 0 });
    expect(removePieces(s, [ids[0]]).pieces).toHaveLength(0);
  });

  it('duplicates a subtree with an offset', () => {
    const { s: s0, ids } = withBoxes(2);
    let s = s0;
    s = reparentPiece(s, ids[1], ids[0], { x: 0, y: 0 });
    const r = duplicatePieces(s, [ids[0]]);
    expect(r.sketch.pieces).toHaveLength(4);
    expect(piece(r.sketch, r.ids[0])).toMatchObject({
      x: 16,
      y: 16,
      parentId: null,
    });
  });

  it('reorders among siblings', () => {
    const { s, ids } = withBoxes(2);
    const next = reorderPiece(s, ids[0], 1);
    expect(piece(next, ids[0]).order).toBeGreaterThan(
      piece(next, ids[1]).order
    );
  });

  it('aligns and distributes', () => {
    const { s, ids } = withBoxes(3);
    const left = alignPieces(s, ids, 'left');
    expect(ids.map((id) => piece(left, id).x)).toEqual([0, 0, 0]);
    const moved = {
      ...s,
      pieces: s.pieces.map((p) => (p.id === ids[1] ? { ...p, x: 20 } : p)),
    };
    const spread = distributePieces(moved, ids, 'x');
    expect(ids.map((id) => piece(spread, id).x)).toEqual([0, 50, 100]);
  });
});

describe('measure and shells', () => {
  it('measures gaps and insets', () => {
    expect(
      measureMarks(
        { x: 0, y: 0, w: 10, h: 10 },
        { x: 30, y: 0, w: 10, h: 10 }
      ).map((m) => m.value)
    ).toEqual([20]);
    expect(
      measureMarks(
        { x: 10, y: 10, w: 10, h: 10 },
        { x: 0, y: 0, w: 40, h: 40 }
      ).map((m) => m.value)
    ).toEqual([10, 20, 10, 20]);
  });

  it('gives every Shell its regions', () => {
    const s = base();
    const f = s.frames[0];
    expect(shellZones(f).map((z) => z.label)).toEqual([
      'Header',
      'Content',
      'Footer',
    ]);
    expect(
      shellZones({ ...f, content: { kind: 'shell', shell: 'fill' } })
    ).toEqual([]);
    expect(
      shellZones({
        ...f,
        content: {
          kind: 'shell',
          shell: 'assignment',
          assignmentView: 'grader',
        },
      }).map((z) => z.label)
    ).toEqual(['Header', 'Students', 'Responses', 'Rubric']);
  });
});

describe('review fixes', () => {
  const nested = () => {
    const { s: s0, ids } = withBoxes(1);
    const r = addPiece(
      s0,
      frameId(s0),
      ids[0],
      { kind: 'box' },
      { x: 4, y: 4 }
    );
    return { s: r.sketch, parent: ids[0], child: r.pieceId };
  };
  it('duplicates a selected parent and child once', () => {
    const { s, parent, child } = nested();
    const out = duplicatePieces(s, [parent, child]);
    const idsAll = out.sketch.pieces.map((p) => p.id);
    expect(new Set(idsAll).size).toBe(idsAll.length);
    expect(out.ids).toHaveLength(1);
  });
  it('nudges a selected parent and child once', () => {
    const { s, parent, child } = nested();
    const before = s.pieces.find((p) => p.id === child);
    const out = nudgePieces(s, [parent, child], 4, 0);
    expect(out.pieces.find((p) => p.id === child)?.x).toBe(before?.x);
  });
  it('reads border widths', () => {
    expect(borderPx('border-slate-200')).toEqual({ left: 1, top: 1 });
    expect(borderPx('border-2 border-slate-200')).toEqual({ left: 2, top: 2 });
    expect(borderPx('border-t border-slate-200')).toEqual({ left: 0, top: 1 });
  });
});
