import { describe, expect, it } from 'vitest';
import type { Sketch, SketchPiece } from '@/functions/src/shared/sketch/types';
import {
  groupBoxAfterDrag,
  mapRect,
  resizePieceGroup,
  scaleTextClasses,
  textSizePx,
  topSelected,
} from './groupResize';

const box = { x: 100, y: 100, w: 200, h: 100 };

describe('groupBoxAfterDrag', () => {
  it('keeps the shape on a corner and anchors the opposite corner', () => {
    const r = groupBoxAfterDrag(box, 'se', 200, 10, false, 8);
    expect(r).toEqual({ x: 100, y: 100, w: 400, h: 200 });
    const nw = groupBoxAfterDrag(box, 'nw', -100, 0, false, 8);
    expect(nw).toEqual({ x: 0, y: 50, w: 300, h: 150 });
  });

  it('stretches freely with Shift on a corner', () => {
    expect(groupBoxAfterDrag(box, 'se', 100, -50, true, 8)).toEqual({
      x: 100,
      y: 100,
      w: 300,
      h: 50,
    });
  });

  it('stretches one way from a side handle', () => {
    expect(groupBoxAfterDrag(box, 'w', 50, 999, false, 8)).toEqual({
      x: 150,
      y: 100,
      w: 150,
      h: 100,
    });
  });

  it('never shrinks below the minimum', () => {
    const r = groupBoxAfterDrag(box, 'se', -1000, -1000, false, 8);
    expect(r.h).toBeCloseTo(8);
    expect(r.w).toBeCloseTo(16);
    expect(groupBoxAfterDrag(box, 'e', -1000, 0, false, 8).w).toBe(8);
  });
});

describe('mapRect', () => {
  it('scales a rect from one box to another', () => {
    expect(
      mapRect({ x: 200, y: 150, w: 50, h: 20 }, box, {
        x: 0,
        y: 0,
        w: 400,
        h: 200,
      })
    ).toEqual({ x: 200, y: 100, w: 100, h: 40 });
  });
});

describe('text sizes', () => {
  it('reads named and arbitrary sizes', () => {
    expect(textSizePx('text-sm')).toBe(14);
    expect(textSizePx('text-[13px]')).toBe(13);
    expect(textSizePx('text-[1.5rem]')).toBe(24);
    expect(textSizePx('text-slate-900')).toBeNull();
  });

  it('scales the size class and keeps the rest', () => {
    expect(scaleTextClasses('text-sm', 2, null)).toBe('text-[28px]');
    expect(scaleTextClasses('leading-[20px] leading-tight', 1.5, null)).toBe(
      'leading-[30px] leading-tight'
    );
    expect(scaleTextClasses(undefined, 1.5, 16)).toBe('text-[24px]');
    expect(scaleTextClasses(undefined, 1.5, null)).toBeUndefined();
  });
});

const piece = (p: Partial<SketchPiece> & { id: string }): SketchPiece =>
  ({
    kind: 'box',
    frameId: 'f',
    parentId: null,
    order: 0,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    ...p,
  }) as SketchPiece;

const sketchOf = (pieces: SketchPiece[]): Sketch =>
  ({ frames: [], pieces, instructions: [] }) as unknown as Sketch;

describe('topSelected', () => {
  it('drops Pieces whose ancestor is also selected', () => {
    const pieces = [
      piece({ id: 'a' }),
      piece({ id: 'b', parentId: 'a' }),
      piece({ id: 'c', parentId: 'b' }),
      piece({ id: 'd' }),
    ];
    expect(topSelected(pieces, ['c', 'a', 'd'])).toEqual(['a', 'd']);
  });
});

describe('resizePieceGroup', () => {
  const pieces: SketchPiece[] = [
    piece({ id: 'card', x: 0, y: 0, w: 100, h: 50 }),
    {
      ...piece({ id: 'label', parentId: 'card', x: 10, y: 10, w: 80, h: 20 }),
      kind: 'text',
      text: 'Hi',
      copy: { source: 'new' },
      style: { textSize: 'text-sm', textColor: 'text-slate-900' },
    },
    {
      ...piece({ id: 'title', x: 100, y: 0, w: 100, h: 50 }),
      kind: 'text',
      text: 'Title',
      copy: { source: 'new' },
    },
  ];
  const items = [
    {
      id: 'card',
      abs0: { x: 0, y: 0, w: 100, h: 50 },
      parentAbs: { x: 0, y: 0 },
    },
    {
      id: 'title',
      abs0: { x: 100, y: 0, w: 100, h: 50 },
      parentAbs: { x: 0, y: 0 },
    },
  ];
  const box0 = { x: 0, y: 0, w: 200, h: 50 };
  const box1 = { x: 0, y: 0, w: 400, h: 100 };

  it('scales every Piece, what is nested in them and their text', () => {
    const out = resizePieceGroup(sketchOf(pieces), pieces, items, box0, box1, {
      proportional: true,
      fontPx: new Map([['title', 16]]),
    });
    const by = new Map(out.pieces.map((p) => [p.id, p]));
    expect(by.get('card')).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
    expect(by.get('title')).toMatchObject({ x: 200, y: 0, w: 200, h: 100 });
    expect(by.get('label')).toMatchObject({ x: 20, y: 20, w: 160, h: 40 });
    expect(by.get('label')?.style).toEqual({
      textSize: 'text-[28px]',
      textColor: 'text-slate-900',
    });
    expect(by.get('title')?.style).toEqual({ textSize: 'text-[32px]' });
  });

  it('stretching moves and sizes the selected Pieces only', () => {
    const wide = { x: 0, y: 0, w: 400, h: 50 };
    const out = resizePieceGroup(sketchOf(pieces), pieces, items, box0, wide, {
      proportional: false,
      fontPx: new Map([['title', 16]]),
    });
    const by = new Map(out.pieces.map((p) => [p.id, p]));
    expect(by.get('title')).toMatchObject({ x: 200, w: 200, h: 50 });
    expect(by.get('title')?.style).toBeUndefined();
    expect(by.get('label')).toBe(pieces[1]);
  });

  it('starts again from the base each move, so nothing compounds', () => {
    const once = resizePieceGroup(sketchOf(pieces), pieces, items, box0, box1, {
      proportional: true,
    });
    const twice = resizePieceGroup(once, pieces, items, box0, box1, {
      proportional: true,
    });
    expect(twice.pieces).toEqual(once.pieces);
  });

  it('keeps a hugging Piece its own size when stretching, centred where it lands', () => {
    const out = resizePieceGroup(sketchOf(pieces), pieces, items, box0, box1, {
      proportional: false,
      keepsSize: (p) => p.id === 'title',
    });
    const title = out.pieces.find((p) => p.id === 'title');
    expect(title).toMatchObject({ x: 250, y: 25, w: 100, h: 50 });
  });
});

describe('components', () => {
  const button = {
    ...piece({ id: 'btn', parentId: 'card', x: 50, y: 10, w: 60, h: 30 }),
    kind: 'component',
    component: 'Button',
    props: {},
  } as SketchPiece;
  const card = piece({ id: 'card', w: 120, h: 50 });
  const items = [
    {
      id: 'card',
      abs0: { x: 0, y: 0, w: 120, h: 50 },
      parentAbs: { x: 0, y: 0 },
    },
  ];
  const box0 = { x: 0, y: 0, w: 120, h: 50 };

  it('zooms a nested component with the group, and back to none at 1', () => {
    const half = resizePieceGroup(
      sketchOf([card, button]),
      [card, button],
      items,
      box0,
      { x: 0, y: 0, w: 60, h: 25 },
      { proportional: true }
    );
    const btn = half.pieces.find((p) => p.id === 'btn');
    expect(btn?.style).toEqual({ turn: '[zoom:0.5]' });
    expect(btn).toMatchObject({ x: 25, y: 5, w: 30, h: 15 });
    const back = resizePieceGroup(
      half,
      [card, btn as SketchPiece],
      items,
      { x: 0, y: 0, w: 60, h: 25 },
      box0,
      { proportional: true }
    );
    expect(back.pieces.find((p) => p.id === 'btn')?.style).toEqual({});
  });
});

describe('size limits', () => {
  it('stops at a per-axis minimum', () => {
    const r = groupBoxAfterDrag(box, 'e', -1000, 0, false, { w: 120, h: 8 });
    expect(r.w).toBe(120);
  });

  it('leaves a size class it cannot read alone', () => {
    expect(scaleTextClasses('text-sm/6', 2, 16)).toBe('text-sm/6');
    expect(scaleTextClasses('text-[1em]', 2, 16)).toBe('text-[1em]');
    expect(scaleTextClasses('text-[#333]', 2, 16)).toBe(
      'text-[#333] text-[32px]'
    );
  });
});

describe('line height', () => {
  it('scales a fixed named line height', () => {
    expect(scaleTextClasses('leading-5', 2, null)).toBe('leading-[40px]');
  });

  it('gives inherited text a line height that scales with its letters', () => {
    const one: SketchPiece[] = [
      {
        ...piece({ id: 't', x: 0, y: 0, w: 100, h: 20 }),
        kind: 'text',
        text: 'Counts in the gradebook',
        copy: { source: 'new' },
        style: { textSize: 'text-sm' },
      },
    ];
    const out = resizePieceGroup(
      sketchOf(one),
      one,
      [
        {
          id: 't',
          abs0: { x: 0, y: 0, w: 100, h: 20 },
          parentAbs: { x: 0, y: 0 },
        },
      ],
      { x: 0, y: 0, w: 100, h: 20 },
      { x: 0, y: 0, w: 200, h: 40 },
      { proportional: true, linePx: new Map([['t', 20]]) }
    );
    const t = out.pieces[0];
    expect(t.style?.textSize).toBe('text-[28px]');
    expect(t.style?.leading).toBe('leading-[40px]');
    expect(t.h).toBe(40);
  });
});
