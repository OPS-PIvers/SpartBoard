import { describe, expect, it } from 'vitest';
import { createEmptySketch } from '@/utils/sketch';
import type { Sketch, SketchFrame, SketchPiece } from '@/types/sketch';
import {
  addFrame,
  addWidgetFrame,
  packFrame,
  piecesFingerprint,
  reopenUnpacked,
  restoreLiveWidget,
  unpackInPlace,
  recordFrameSize,
  setWidgetOptions,
  widgetWindowSize,
  frameShownSize,
  fitWidgetFrames,
  moveFrames,
  removeFrames,
  addInstruction,
  addPointer,
  removePointer,
  setPointer,
  addPiece,
  alignPieces,
  borderPx,
  copyPieces,
  pastePieces,
  keyboardPasteInto,
  movePiecesToFrame,
  distributePieces,
  duplicateFrame,
  duplicatePieces,
  nudgePieces,
  refitRect,
  removeFrame,
  removePieces,
  reorderPiece,
  reparentPiece,
  updatePiece,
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

  it('adds a Blank Frame at widget size with no regions or window chrome', () => {
    const { sketch, frameId: id } = addFrame(base(), 'blank');
    const f = sketch.frames.find((x) => x.id === id);
    expect(f).toMatchObject({
      w: 400,
      h: 300,
      showChrome: false,
      content: { kind: 'shell', shell: 'blank' },
    });
    expect(f && shellZones(f)).toEqual([]);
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

  it('adds, moves and removes a note callout arrow, and unlinks a removed Piece', () => {
    const { s: s0, ids } = withBoxes(1);
    const fid = frameId(s0);
    const created = addInstruction(
      s0,
      'note',
      { x: 400, y: 0 },
      { frameId: fid, pieceId: ids[0] },
      { x: 20, y: 20 }
    );
    const { id } = created;
    let s = created.sketch;
    const pointersOf = (x: Sketch) => {
      const n = x.instructions.find((i) => i.id === id);
      return n?.kind === 'note' ? (n.pointers ?? []) : [];
    };
    expect(pointersOf(s)).toEqual([
      { x: 20, y: 20, frameId: fid, pieceId: ids[0] },
    ]);
    const added = addPointer(s, id, { x: 5.4, y: 9.6 });
    expect(added.index).toBe(1);
    s = setPointer(added.sketch, id, 1, { x: 30, y: 40, frameId: fid });
    expect(pointersOf(s)[1]).toEqual({ x: 30, y: 40, frameId: fid });
    s = removePieces(s, [ids[0]]);
    expect(pointersOf(s)[0]).toEqual({ x: 20, y: 20, frameId: fid });
    expect(s.instructions[0].pieceId).toBeUndefined();
    s = removePointer(s, id, 0);
    expect(pointersOf(s)).toEqual([{ x: 30, y: 40, frameId: fid }]);
    s = removeFrame(s, fid);
    expect(pointersOf(s)).toEqual([{ x: 30, y: 40 }]);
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

describe('working widget frames', () => {
  const widgetFrame = () => {
    const r = addWidgetFrame(base(), 'poll');
    return { s: r.sketch, id: r.frameId };
  };
  const frame = (s: Sketch, id: string) =>
    s.frames.find((f) => f.id === id) as Sketch['frames'][number];

  it('makes the Frame the widget window, with no page around it', () => {
    const { s, id } = widgetFrame();
    const f = frame(s, id);
    expect({ w: f.w, h: f.h }).toEqual(widgetWindowSize(f));
    expect(fitWidgetFrames(s)).toBe(s);
  });

  it('fits a Frame saved with the old dark page around its window', () => {
    const { s, id } = widgetFrame();
    const f = frame(s, id);
    const win = widgetWindowSize(f);
    const old = {
      ...s,
      frames: [{ ...f, x: 100, y: 200, w: win.w + 48, h: win.h + 80 }],
    };
    expect(frame(fitWidgetFrames(old), id)).toMatchObject({
      x: 124,
      y: 256,
      w: win.w,
      h: win.h,
    });
    const noWindow = {
      ...s,
      frames: [
        {
          ...f,
          x: 0,
          y: 0,
          w: 700,
          h: 500,
          content: {
            kind: 'widget' as const,
            widgetType: 'poll' as const,
            fixture: 'typical' as const,
          },
        },
      ],
    };
    expect(frame(fitWidgetFrames(noWindow), id)).toMatchObject({
      x: 24,
      y: 56,
      w: 652,
      h: 420,
      content: { windowW: 652, windowH: 420 },
    });
  });

  it('keeps the window size when Settings turns on and off', () => {
    const { s, id } = widgetFrame();
    const before = widgetWindowSize(frame(s, id));
    const on = setWidgetOptions(s, id, { showSettings: true });
    expect(widgetWindowSize(frame(on, id))).toEqual(before);
    expect(frame(on, id).w).toBeGreaterThan(frame(s, id).w);
    const neighbour = addFrame(s, 'standard');
    const nx = frame(neighbour.sketch, neighbour.frameId).x;
    const pushed = setWidgetOptions(neighbour.sketch, id, {
      showSettings: true,
    });
    expect(frame(pushed, neighbour.frameId).x).toBe(
      nx + frame(on, id).w - frame(s, id).w
    );
    expect(
      frame(
        setWidgetOptions(pushed, id, { showSettings: false }),
        neighbour.frameId
      ).x
    ).toBe(nx);
    const off = setWidgetOptions(on, id, { showSettings: false });
    expect(widgetWindowSize(frame(off, id))).toEqual(before);
    expect(frame(off, id)).toMatchObject({
      w: frame(s, id).w,
      h: frame(s, id).h,
    });
  });

  it('sets and clears a view and the toolbar, keeping the window size', () => {
    const { s, id } = widgetFrame();
    const before = widgetWindowSize(frame(s, id));
    const on = setWidgetOptions(s, id, { view: 'results', showToolbar: true });
    expect(frame(on, id).content).toMatchObject({
      view: 'results',
      toolbar: true,
    });
    expect(widgetWindowSize(frame(on, id))).toEqual(before);
    expect(frame(on, id).h).toBeGreaterThan(frame(s, id).h);
    const kept = setWidgetOptions(on, id, { fixture: 'stress' });
    expect(frame(kept, id).content).toMatchObject({ view: 'results' });
    const off = setWidgetOptions(kept, id, { view: null, showToolbar: false });
    expect(frame(off, id).content).not.toHaveProperty('view');
    expect(frame(off, id).content).not.toHaveProperty('toolbar');
    expect(frame(off, id).h).toBe(frame(s, id).h);
  });

  it('works an old window size back out of a Frame with Toolbar on', () => {
    const { s, id } = widgetFrame();
    const before = widgetWindowSize(frame(s, id));
    const on = setWidgetOptions(s, id, { showToolbar: true });
    const f = frame(on, id);
    if (f.content.kind !== 'widget') throw new Error('not a widget');
    const { windowW: _w, windowH: _h, ...rest } = f.content;
    expect(widgetWindowSize({ ...f, content: rest })).toEqual(before);
  });

  it('resizes the window by the drag and records only window sizes', () => {
    const { s, id } = widgetFrame();
    const f = frame(s, id);
    const win = widgetWindowSize(f);
    const dragged = resizeFrame(s, id, {
      x: f.x,
      y: f.y,
      w: f.w + 40,
      h: f.h + 20,
    });
    expect(widgetWindowSize(frame(dragged, id))).toEqual({
      w: win.w + 40,
      h: win.h + 20,
    });
    expect(frame(dragged, id).sizesDesignedAt).toEqual([win]);
    const recorded = recordFrameSize(dragged, id);
    expect(frame(recorded, id).sizesDesignedAt).toEqual([
      win,
      { w: win.w + 40, h: win.h + 20 },
    ]);
  });

  const unpackedPieces = (frameId: string): SketchPiece[] => [
    {
      id: 'root',
      frameId,
      parentId: null,
      order: 0,
      x: 24,
      y: 56,
      w: 300,
      h: 200,
      kind: 'box',
      style: { bg: 'bg-white', radius: 'rounded-[12px]' },
    },
    {
      id: 'title',
      frameId,
      parentId: 'root',
      order: 0,
      x: 10,
      y: 10,
      w: 100,
      h: 20,
      kind: 'text',
      text: 'Poll',
      copy: { source: 'new' },
    },
  ];

  it('unpacks in place on the same Frame and packs straight back when nothing changed', () => {
    const { s, id } = widgetFrame();
    const before = frame(s, id);
    const open = unpackInPlace(s, id, unpackedPieces(id));
    expect(open.frames).toHaveLength(s.frames.length);
    expect(frame(open, id)).toMatchObject({ x: before.x, w: before.w });
    expect(frame(open, id).content).toMatchObject({
      kind: 'widget',
      unpack: { state: 'open' },
    });
    expect(open.pieces.filter((p) => p.frameId === id)).toHaveLength(2);
    // Window controls do nothing while the Pieces are out.
    expect(setWidgetOptions(open, id, { showSettings: true })).toEqual(open);
    const packed = packFrame(open, id);
    expect(packed.edited).toBe(false);
    expect(packed.sketch.pieces).toHaveLength(0);
    expect(frame(packed.sketch, id)).toEqual(before);
  });

  it('replaces edited Pieces with the live widget as it is now, only when asked', () => {
    const { s, id } = widgetFrame();
    const open = unpackInPlace(s, id, unpackedPieces(id));
    const moved = {
      ...open,
      pieces: open.pieces.map((p) => (p.id === 'title' ? { ...p, x: 40 } : p)),
    };
    const locked = addInstruction(
      packFrame(moved, id).sketch,
      'note',
      { x: 0, y: 0 },
      { frameId: id, pieceId: 'title' }
    ).sketch;
    const rolled = [{ ...unpackedPieces(id)[0], id: 'rolled', x: 9 }];
    expect(unpackInPlace(locked, id, rolled)).toBe(locked);
    const again = unpackInPlace(locked, id, rolled, true);
    expect(again.instructions[0]).not.toHaveProperty('pieceId');
    expect(
      again.pieces.filter((p) => p.frameId === id).map((p) => p.id)
    ).toEqual(['rolled']);
    expect(frame(again, id).content).toMatchObject({
      unpack: { state: 'open' },
    });
    expect(packFrame(again, id).edited).toBe(false);
  });

  it('locks edited Pieces when packed, then reopens or resets them', () => {
    const { s, id } = widgetFrame();
    const open = unpackInPlace(s, id, unpackedPieces(id));
    const moved = {
      ...open,
      pieces: open.pieces.map((p) => (p.id === 'title' ? { ...p, x: 40 } : p)),
    };
    const packed = packFrame(moved, id);
    expect(packed.edited).toBe(true);
    expect(frame(packed.sketch, id).content).toMatchObject({
      unpack: { state: 'locked' },
    });
    expect(packed.sketch.pieces).toHaveLength(2);
    const reopened = reopenUnpacked(packed.sketch, id);
    expect(frame(reopened, id).content).toMatchObject({
      unpack: { state: 'open' },
    });
    const noted = addInstruction(
      reopened,
      'note',
      { x: 0, y: 0 },
      { frameId: id, pieceId: 'title' }
    );
    const live = restoreLiveWidget(noted.sketch, id);
    expect(live.pieces).toHaveLength(0);
    expect(frame(live, id).content).not.toHaveProperty('unpack');
    expect(live.instructions[0]).not.toHaveProperty('pieceId');
    expect(live.instructions[0].frameId).toBe(id);
  });

  it('fingerprints Pieces the same whatever their key or list order', () => {
    const a = unpackedPieces('f');
    const b = [...a]
      .reverse()
      .map(
        (p) => Object.fromEntries(Object.entries(p).reverse()) as SketchPiece
      );
    expect(piecesFingerprint(b)).toBe(piecesFingerprint(a));
    expect(piecesFingerprint([{ ...a[0], x: 25 }, a[1]])).not.toBe(
      piecesFingerprint(a)
    );
  });

  it('resizes an unpacked widget Frame like a drawn one', () => {
    const { s, id } = widgetFrame();
    const open = unpackInPlace(s, id, unpackedPieces(id));
    const f = frame(open, id);
    const win = widgetWindowSize(f);
    const out = resizeFrame(
      open,
      id,
      { x: f.x, y: f.y, w: f.w * 2, h: f.h },
      true
    );
    expect(frame(out, id).w).toBe(f.w * 2);
    expect(widgetWindowSize(frame(out, id))).toEqual(win);
    // Designed sizes stay window sizes, and packing brings the same window back.
    expect(frame(recordFrameSize(out, id), id).sizesDesignedAt).toEqual(
      f.sizesDesignedAt
    );
    const live = packFrame(out, id).sketch;
    expect(widgetWindowSize(frame(live, id))).toEqual(win);
    expect(frame(live, id).sizesDesignedAt).toEqual(f.sizesDesignedAt);
  });

  it('keeps the Pieces as unpacked, and a copy keeps them under its own ids', () => {
    const { s, id } = widgetFrame();
    const open = unpackInPlace(s, id, unpackedPieces(id));
    const content = frame(open, id).content;
    expect(content.kind === 'widget' && content.unpack?.base).toEqual(
      unpackedPieces(id)
    );
    const edited = {
      ...open,
      pieces: open.pieces.filter((p) => p.id !== 'title'),
    };
    const dup = duplicateFrame(edited, id);
    const copy = frame(dup.sketch, dup.frameId).content;
    const base = copy.kind === 'widget' ? (copy.unpack?.base ?? []) : [];
    const root = dup.sketch.pieces.find((p) => p.frameId === dup.frameId);
    expect(base.map((p) => p.frameId)).toEqual([dup.frameId, dup.frameId]);
    expect(base[0].id).toBe(root?.id);
    // The removed title gets a fresh id that still points at the copied root.
    expect(base[1].id).not.toBe('title');
    expect(base[1].parentId).toBe(root?.id);
  });

  it('keeps an unedited copy of an unpacked Frame packable', () => {
    const { s, id } = widgetFrame();
    const open = unpackInPlace(s, id, unpackedPieces(id));
    const dup = duplicateFrame(open, id);
    expect(packFrame(dup.sketch, dup.frameId).edited).toBe(false);
  });
});

describe('copy and paste', () => {
  it('pastes a layer and its children down and right, again on each paste', () => {
    const { s: s0, ids } = withBoxes(3);
    const s = reparentPiece(s0, ids[1], ids[0], { x: 0, y: 0 });
    const clip = copyPieces(s, [ids[0], ids[1]]);
    expect(clip.roots).toEqual([ids[0]]);
    const one = pastePieces(s, clip, 16);
    expect(one.sketch.pieces).toHaveLength(5);
    expect(one.frameId).toBe(frameId(s));
    expect(piece(one.sketch, one.ids[0])).toMatchObject({ x: 16, y: 16 });
    const kids = one.sketch.pieces.filter((p) => p.parentId === one.ids[0]);
    expect(kids).toHaveLength(1);
    const two = pastePieces(one.sketch, clip, 32);
    expect(piece(two.sketch, two.ids[0])).toMatchObject({ x: 32, y: 32 });
  });

  it('still pastes after the copied layer is deleted', () => {
    const { s, ids } = withBoxes(1);
    const clip = copyPieces(s, ids);
    const gone = removePieces(s, ids);
    const r = pastePieces(gone, clip, 16);
    expect(r.sketch.pieces).toHaveLength(1);
    expect(piece(r.sketch, r.ids[0])).toMatchObject({ parentId: null });
  });

  it('pastes with Ctrl+V into the selected Frame, not the one copied from', () => {
    const { s: s0, ids } = withBoxes(1);
    const second = addFrame(s0, 'blank');
    const s = second.sketch;
    const clip = copyPieces(s, ids);
    const into = keyboardPasteInto(s, clip, second.frameId, 16);
    expect(into?.frameId).toBe(second.frameId);
    const r = pastePieces(s, clip, 16, into);
    expect(r.frameId).toBe(second.frameId);
    expect(piece(r.sketch, r.ids[0])).toMatchObject({
      frameId: second.frameId,
      x: 16,
      y: 16,
    });
  });

  it('keeps Ctrl+V in the source Frame when that Frame is selected', () => {
    const { s, ids } = withBoxes(1);
    const clip = copyPieces(s, ids);
    expect(keyboardPasteInto(s, clip, frameId(s), 16)).toBeUndefined();
    expect(keyboardPasteInto(s, clip, null, 16)).toBeUndefined();
  });

  it('keeps a Ctrl+V paste inside a smaller Frame', () => {
    const { s: s0, ids } = withBoxes(1);
    const moved = updatePiece(s0, ids[0], (p) => ({ ...p, x: 900, y: 700 }));
    const second = addFrame(moved, 'blank');
    const frame = second.sketch.frames.find((f) => f.id === second.frameId);
    const p = piece(second.sketch, ids[0]);
    const into = keyboardPasteInto(
      second.sketch,
      copyPieces(second.sketch, ids),
      second.frameId,
      16
    );
    expect(into?.at).toEqual({
      x: Math.max(0, (frame?.w ?? 0) - p.w),
      y: Math.max(0, (frame?.h ?? 0) - p.h),
    });
  });
});

describe('moving layers between Frames', () => {
  it('moves a dropped layer and its children into the Frame under it', () => {
    const { s: s0, ids } = withBoxes(2);
    const nested = reparentPiece(s0, ids[1], ids[0], { x: 0, y: 0 });
    const second = addFrame(nested, 'blank');
    const s = second.sketch;
    const from = s.frames[0];
    const to = s.frames.find((f) => f.id === second.frameId) as SketchFrame;
    const at = { x: to.x - from.x + 30, y: to.y - from.y + 40 };
    const r = movePiecesToFrame(s, [ids[0]], to.id, new Map([[ids[0], at]]));
    expect(piece(r, ids[0])).toMatchObject({
      frameId: to.id,
      parentId: null,
      x: 30,
      y: 40,
    });
    expect(piece(r, ids[1])).toMatchObject({
      frameId: to.id,
      parentId: ids[0],
    });
  });

  it('leaves layers alone when dropped back on their own Frame', () => {
    const { s, ids } = withBoxes(1);
    const r = movePiecesToFrame(
      s,
      ids,
      frameId(s),
      new Map([[ids[0], { x: 5, y: 5 }]])
    );
    expect(r).toBe(s);
  });
});

describe('frame size label and groups', () => {
  it('shows a working widget at its window size, matching the W and H fields', () => {
    const r = addWidgetFrame(base(), 'poll');
    const f = r.sketch.frames.find((x) => x.id === r.frameId);
    if (!f) throw new Error('no frame');
    expect(frameShownSize(f)).toEqual(widgetWindowSize(f));
    expect(frameShownSize(f)).toEqual({ w: f.w, h: f.h });
    const on = setWidgetOptions(r.sketch, r.frameId, { showSettings: true });
    const f2 = on.frames.find((x) => x.id === r.frameId);
    if (!f2) throw new Error('no frame');
    expect(frameShownSize(f2)).toEqual(frameShownSize(f));
  });

  it('shows any other Frame at its own size', () => {
    const s = base();
    const f = s.frames[0];
    expect(frameShownSize(f)).toEqual({ w: f.w, h: f.h });
  });

  it('moves and removes several Frames together', () => {
    const a = addFrame(base(), 'standard');
    const s = a.sketch;
    const [f1, f2] = s.frames;
    const moved = moveFrames(s, [f1, f2], 30, -10);
    expect(moved.frames.map((f) => [f.x, f.y])).toEqual([
      [f1.x + 30, f1.y - 10],
      [f2.x + 30, f2.y - 10],
    ]);
    expect(removeFrames(s, [f1.id, f2.id]).frames).toEqual([]);
  });
});
