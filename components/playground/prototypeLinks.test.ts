import { describe, expect, it } from 'vitest';
import { createEmptySketch, parseSketch } from '@/utils/sketch';
import type { Sketch } from '@/types/sketch';
import {
  addFrame,
  addLinkedFrame,
  addPiece,
  isPackedShell,
  removeFrame,
  setPieceLink,
  setShellPacked,
} from './sketchOps';
import {
  connectorPath,
  connectorPoints,
  followLink,
  menuPosition,
  type PackedNav,
} from './prototypeLinks';

const person = { uid: 'u', email: 'a@example.com', name: 'A' };

const twoFrames = () => {
  let s: Sketch = createEmptySketch('s', person, 1);
  const a = s.frames[0].id;
  const r = addFrame(s, 'blank');
  s = r.sketch;
  const p = addPiece(s, a, null, { kind: 'box' }, { x: 10, y: 10 });
  return { s: p.sketch, a, b: r.frameId, button: p.pieceId };
};

describe('packing a Shell Frame', () => {
  it('packs and unpacks without touching its Shell', () => {
    const { s, a } = twoFrames();
    const packed = setShellPacked(s, a, true);
    expect(isPackedShell(packed.frames[0])).toBe(true);
    expect(packed.frames[0].content).toMatchObject({ shell: 'standard' });
    const back = setShellPacked(packed, a, false);
    expect(back.frames[0].content).toEqual({
      kind: 'shell',
      shell: 'standard',
    });
  });

  it('survives a save and load', () => {
    const { s, a } = twoFrames();
    const loaded = parseSketch('s', setShellPacked(s, a, true));
    expect(isPackedShell(loaded.frames[0])).toBe(true);
  });
});

describe('links', () => {
  it('links a Piece to another Frame and clears it', () => {
    const { s, b, button } = twoFrames();
    const linked = setPieceLink(s, button, { frameId: b, open: 'menu' });
    expect(linked.pieces[0].link).toEqual({ frameId: b, open: 'menu' });
    expect(
      setPieceLink(linked, button, undefined).pieces[0]
    ).not.toHaveProperty('link');
  });

  it('refuses a link to its own Frame or a missing one', () => {
    const { s, a, button } = twoFrames();
    expect(setPieceLink(s, button, { frameId: a, open: 'view' })).toBe(s);
    expect(setPieceLink(s, button, { frameId: 'nope', open: 'view' })).toBe(s);
  });

  it('drops links to a deleted Frame', () => {
    const { s, b, button } = twoFrames();
    const linked = setPieceLink(s, button, { frameId: b, open: 'view' });
    expect(removeFrame(linked, b).pieces[0]).not.toHaveProperty('link');
  });

  it('makes a new linked Blank Frame sized for how it opens', () => {
    const { s, a, button } = twoFrames();
    const view = addLinkedFrame(s, button, 'view');
    const from = s.frames.find((f) => f.id === a);
    const made = view.sketch.frames.find((f) => f.id === view.frameId);
    expect(made).toMatchObject({
      w: from?.w,
      h: from?.h,
      showChrome: false,
      content: { kind: 'shell', shell: 'blank' },
    });
    expect(view.sketch.pieces[0].link).toEqual({
      frameId: view.frameId,
      open: 'view',
    });
    const menu = addLinkedFrame(s, button, 'menu', { x: 900, y: 40 });
    expect(menu.sketch.frames.find((f) => f.id === menu.frameId)).toMatchObject(
      { x: 900, y: 40, w: 200, h: 180 }
    );
  });

  it('drops a stored link to its own Frame or a gone Frame on load', () => {
    const { s, a, button } = twoFrames();
    const raw = {
      ...s,
      pieces: s.pieces.map((p) =>
        p.id === button ? { ...p, link: { frameId: a, open: 'view' } } : p
      ),
    };
    expect(parseSketch('s', raw).pieces[0]).not.toHaveProperty('link');
  });
});

describe('following links in a Packed Frame', () => {
  const start: PackedNav = { page: 'a', overlay: null };
  const anchor = { x: 10, y: 10, w: 80, h: 30 };

  it('a view replaces the page and closes anything open', () => {
    const open: PackedNav = {
      page: 'a',
      overlay: { frameId: 'm', open: 'menu', anchor },
    };
    expect(followLink(open, { frameId: 'b', open: 'view' }, anchor)).toEqual({
      page: 'b',
      overlay: null,
    });
  });

  it('a menu or dialog opens on top of the page', () => {
    expect(followLink(start, { frameId: 'm', open: 'menu' }, anchor)).toEqual({
      page: 'a',
      overlay: { frameId: 'm', open: 'menu', anchor },
    });
  });

  it('a link back to the page closes the dialog', () => {
    const open: PackedNav = {
      page: 'a',
      overlay: { frameId: 'd', open: 'dialog', anchor },
    };
    expect(followLink(open, { frameId: 'a', open: 'dialog' }, anchor)).toEqual({
      page: 'a',
      overlay: null,
    });
  });

  it('a menu opens under its Piece, or above it near the bottom', () => {
    const frame = { w: 400, h: 300 };
    expect(menuPosition(anchor, { w: 200, h: 100 }, frame)).toEqual({
      x: 10,
      y: 44,
    });
    expect(
      menuPosition({ x: 350, y: 250, w: 40, h: 30 }, { w: 200, h: 100 }, frame)
    ).toEqual({ x: 200, y: 146 });
  });
});

describe('connectorPoints', () => {
  const source = { x: 0, y: 0, w: 400, h: 500 };
  const from = { x: 300, y: 100, w: 80, h: 40 };

  it('runs straight from the Piece to a Frame beside its own', () => {
    const pts = connectorPoints(from, source, { x: 480, y: 0, w: 400, h: 400 });
    expect(pts[0]).toEqual({ x: 380, y: 120 });
    expect(pts.at(-1)).toEqual({ x: 480, y: 120 });
    expect(
      connectorPoints(from, source, { x: -500, y: 0, w: 400, h: 400 })[0]
    ).toEqual({ x: 300, y: 120 });
  });

  it('goes around the side of a Frame stacked above or below', () => {
    const below = { x: 0, y: 560, w: 420, h: 400 };
    const pts = connectorPoints(from, source, below);
    expect(pts[0]).toEqual({ x: 380, y: 120 });
    // The gutter clears both Frames, and the arrow lands on the target's side near its top.
    expect(pts[1].x).toBeGreaterThan(420);
    expect(pts.at(-1)).toEqual({ x: 420, y: 576 });
  });

  it('leaves by the side that crosses fewer Pieces', () => {
    const below = { x: 0, y: 560, w: 420, h: 400 };
    const select = { x: 385, y: 105, w: 10, h: 30 };
    const pts = connectorPoints(from, source, below, [select]);
    expect(pts[0]).toEqual({ x: 300, y: 120 });
    expect(pts[1].x).toBeLessThan(0);
    expect(pts.at(-1)).toEqual({ x: 0, y: 576 });
  });
});

describe('connectorPath', () => {
  it('rounds the corners and ends on the target edge', () => {
    const d = connectorPath(
      { x: 0, y: 0, w: 100, h: 40 },
      { x: 0, y: 0, w: 200, h: 200 },
      { x: 0, y: 300, w: 200, h: 200 }
    );
    expect(d.startsWith('M 0 20')).toBe(true);
    expect(d).toContain('Q');
    expect(d.endsWith('L 0 316')).toBe(true);
  });
});
