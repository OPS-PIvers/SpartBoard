import { describe, expect, it } from 'vitest';
import type { Sketch, SketchFrame, SketchPiece } from '@/types/sketch';
import { piecesFingerprint } from '@/utils/sketchChanges';
import { liveEdits } from './liveEdits';
import {
  foldWrappers,
  frameWindowPiece,
  tidyUnpackedFrames,
} from './frameLayers';

const origin = (path?: string) => ({
  widgetType: 'dice' as const,
  file: 'components/widgets/DiceWidget',
  ...(path ? { path } : {}),
});

const box = (
  id: string,
  parentId: string | null,
  order: number,
  rect: [number, number, number, number],
  extra: Partial<SketchPiece> = {}
): SketchPiece =>
  ({
    id,
    frameId: 'f',
    parentId,
    order,
    x: rect[0],
    y: rect[1],
    w: rect[2],
    h: rect[3],
    kind: 'box',
    origin: origin(`${id}-path`),
    ...extra,
  }) as SketchPiece;

// The dice widget as Unpack read it: window, clip, padding wrapper, a die with a see-through face, and the button.
const dice = (): SketchPiece[] => [
  box('win', null, 0, [0, 0, 329, 236], {
    style: { bg: 'bg-[rgba(255,255,255,0.8)]', radius: 'rounded-2xl' },
    origin: origin('/0div/0div'),
  }),
  box('clip', 'win', 0, [0, 0, 327, 234], {
    style: { radius: 'rounded-[16px]', overflow: 'overflow-hidden' },
  }),
  box('pad', 'clip', 0, [0, 0, 327, 234], { style: { padding: 'p-0' } }),
  box('die', 'pad', 0, [86, 21, 155, 155], { style: { bg: 'bg-white' } }),
  box('face', 'die', 0, [0, 0, 155, 155]),
  box('pip1', 'face', 0, [30, 30, 26, 26], { style: { bg: 'bg-slate-800' } }),
  box('pip2', 'face', 1, [98, 98, 26, 26], { style: { bg: 'bg-slate-800' } }),
  box('btn', 'pad', 1, [7, 190, 313, 36], { style: { bg: 'bg-purple-600' } }),
];

const byId = (list: SketchPiece[]) => new Map(list.map((p) => [p.id, p]));

const unpackedFrame = (
  w: number,
  h: number,
  base?: SketchPiece[]
): SketchFrame => ({
  id: 'f',
  name: 'Dice',
  x: 100,
  y: 100,
  w,
  h,
  showChrome: true,
  showSettings: false,
  sizesDesignedAt: [],
  content: {
    kind: 'widget',
    widgetType: 'dice',
    fixture: 'empty',
    windowW: 329,
    windowH: 236,
    unpack: {
      state: 'locked',
      fingerprint: piecesFingerprint(base ?? dice()),
      ...(base ? { base } : {}),
    },
  },
});

const sketchOf = (frame: SketchFrame, pieces: SketchPiece[]): Sketch =>
  ({
    id: 's',
    title: 'Dice',
    frames: [frame],
    pieces,
    instructions: [],
  }) as unknown as Sketch;

describe('foldWrappers', () => {
  it('drops the see-through wrappers and keeps what paints', () => {
    const out = byId(foldWrappers(dice(), { w: 329, h: 236 }));
    expect([...out.keys()].sort()).toEqual(
      ['btn', 'die', 'pip1', 'pip2', 'win'].sort()
    );
    // The clip moves onto the window it matched.
    expect(out.get('win')?.style?.overflow).toBe('overflow-hidden');
    expect(out.get('die')).toMatchObject({ parentId: 'win', x: 86, y: 21 });
    expect(out.get('btn')).toMatchObject({ parentId: 'win', order: 1 });
    expect(out.get('pip2')).toMatchObject({ parentId: 'die', x: 98, y: 98 });
  });

  it('keeps each lifted part findable on the live widget', () => {
    const out = byId(foldWrappers(dice(), { w: 329, h: 236 }));
    expect(out.get('die')?.origin?.path).toBe('clip-path/pad-path/die-path');
    expect(out.get('pip1')?.origin?.path).toBe('face-path/pip1-path');
  });

  it('lifts the parts a see-through row held, where they showed', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
      box('row', 'win', 0, [10, 10, 100, 40]),
      box('a', 'row', 0, [0, 0, 40, 40], { style: { bg: 'bg-white' } }),
      box('b', 'row', 1, [50, 0, 40, 40], { style: { bg: 'bg-white' } }),
    ];
    const out = byId(foldWrappers(list, { w: 300, h: 200 }));
    expect(out.has('row')).toBe(false);
    expect(out.get('b')).toMatchObject({ parentId: 'win', x: 60, y: 10 });
  });

  it('keeps a scroll area smaller than its parent, so its clip stays', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
      box('list', 'win', 0, [0, 40, 300, 160], {
        style: { overflow: 'overflow-hidden' },
      }),
      box('a', 'list', 0, [0, 0, 300, 400], { style: { bg: 'bg-white' } }),
    ];
    expect(foldWrappers(list, { w: 300, h: 200 })).toHaveLength(3);
  });

  it('makes a page that covers the window the window fill', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], {
        style: { bg: 'bg-white/80', radius: 'rounded-2xl' },
      }),
      box('page', 'win', 0, [1, 1, 298, 198], { style: { bg: 'bg-white' } }),
      box('a', 'page', 0, [10, 10, 40, 40], { style: { bg: 'bg-slate-100' } }),
    ];
    const out = byId(foldWrappers(list, { w: 300, h: 200 }));
    expect(out.has('page')).toBe(false);
    expect(out.get('win')?.style?.bg).toBe('bg-white');
    expect(out.get('a')).toMatchObject({ parentId: 'win', x: 11, y: 11 });
  });

  it('keeps a painted box with something drawn under it', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
      box('under', 'win', 0, [10, 10, 40, 40], { style: { bg: 'bg-red-100' } }),
      box('page', 'win', 1, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
    ];
    expect(foldWrappers(list, { w: 300, h: 200 })).toHaveLength(3);
  });

  it('drops a clip that cuts nothing', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
      box('area', 'win', 0, [0, 0, 300, 160], {
        style: { overflow: 'overflow-hidden' },
      }),
      box('a', 'area', 0, [10, 10, 40, 40], { style: { bg: 'bg-white' } }),
    ];
    const out = byId(foldWrappers(list, { w: 300, h: 200 }));
    expect(out.has('area')).toBe(false);
    expect(out.get('win')?.style?.overflow).toBeUndefined();
  });

  it('never folds a box a person added', () => {
    const list = [
      box('win', null, 0, [0, 0, 300, 200], { style: { bg: 'bg-white' } }),
      box('mine', 'win', 0, [0, 0, 300, 200], { origin: undefined }),
    ];
    expect(foldWrappers(list, { w: 300, h: 200 })).toHaveLength(2);
  });
});

describe('frameWindowPiece', () => {
  it('is the window when it fills an unpacked Frame', () => {
    const pieces = dice();
    expect(frameWindowPiece(unpackedFrame(329, 236), pieces)?.id).toBe('win');
    expect(frameWindowPiece(unpackedFrame(377, 316), pieces)).toBeUndefined();
  });
});

describe('tidyUnpackedFrames', () => {
  it('folds a saved Frame and keeps it untouched for Preview', () => {
    const s = tidyUnpackedFrames(
      sketchOf(unpackedFrame(329, 236), dice()),
      piecesFingerprint
    );
    const frame = s.frames[0];
    expect(s.pieces).toHaveLength(5);
    if (frame.content.kind !== 'widget') throw new Error('widget');
    expect(frame.content.unpack?.fingerprint).toBe(piecesFingerprint(s.pieces));
  });

  it('fits a Frame that kept the old page around its window', () => {
    const shifted = dice().map((p) =>
      p.parentId === null ? { ...p, x: 24, y: 56 } : p
    );
    const s = tidyUnpackedFrames(
      sketchOf(unpackedFrame(329 + 48, 236 + 80, shifted), shifted),
      piecesFingerprint
    );
    expect(s.frames[0]).toMatchObject({ x: 124, y: 156, w: 329, h: 236 });
    expect(byId(s.pieces).get('win')).toMatchObject({ x: 0, y: 0 });
    expect(frameWindowPiece(s.frames[0], s.pieces)?.id).toBe('win');
  });

  it('keeps edits made before the tidy-up as the same edits', () => {
    const base = dice();
    const edited = base.map((p) =>
      p.id === 'die' ? { ...p, x: 96, w: 140, h: 140 } : p
    );
    const before = liveEdits(base, edited);
    const s = tidyUnpackedFrames(
      sketchOf(unpackedFrame(329, 236, base), edited),
      piecesFingerprint
    );
    const frame = s.frames[0];
    if (frame.content.kind !== 'widget') throw new Error('widget');
    // The folded face only rode along with the die; every other edit is unchanged.
    expect(liveEdits(frame.content.unpack?.base, s.pieces)).toEqual(
      before.filter((e) => e.id !== 'face')
    );
  });

  it('leaves a wrapper a note for Claude points at', () => {
    const sketch = {
      ...sketchOf(unpackedFrame(329, 236), dice()),
      instructions: [
        { id: 'n', kind: 'arrow', x: 0, y: 0, toX: 1, toY: 1, pieceId: 'face' },
      ],
    } as unknown as Sketch;
    const s = tidyUnpackedFrames(sketch, piecesFingerprint);
    expect(s.pieces.some((p) => p.id === 'face')).toBe(true);
    expect(s.pieces.some((p) => p.id === 'pad')).toBe(false);
  });
});
