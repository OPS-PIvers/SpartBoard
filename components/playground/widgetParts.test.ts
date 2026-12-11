import { describe, expect, it } from 'vitest';
import type { SketchPiece } from '@/types/sketch';
import { COMPONENT_FRAME_ID } from '@/types/sketch';
import {
  findWidgetPart,
  rememberWidgetParts,
  widgetParts,
} from './widgetParts';

const base = {
  frameId: 'f1',
  order: 0,
  x: 0,
  y: 0,
  w: 100,
  h: 30,
};
const box = (
  id: string,
  parentId: string | null,
  extra: Partial<SketchPiece> = {}
): SketchPiece =>
  ({ ...base, id, parentId, kind: 'box', ...extra }) as SketchPiece;
const text = (
  id: string,
  parentId: string | null,
  t: string,
  extra: Partial<SketchPiece> = {}
): SketchPiece =>
  ({
    ...base,
    id,
    parentId,
    kind: 'text',
    text: t,
    copy: { source: 'new' },
    ...extra,
  }) as SketchPiece;

const page = { w: 1000, h: 800 };

describe('widgetParts', () => {
  it('lists painted boxes with what is inside them, placed from their corner', () => {
    const pieces: SketchPiece[] = [
      box('wrap', null, { x: 10, y: 20, w: 400, h: 200 }),
      box('btn', 'wrap', {
        x: 30,
        y: 40,
        w: 96,
        h: 26,
        name: 'Button',
        style: { bg: 'bg-brand-blue-primary' },
        origin: { widgetType: 'quiz', path: '0.1', at: { x: 5, y: 5 } },
      }),
      text('label', 'btn', 'Monitor', { x: 8, y: 4, w: 60, h: 18 }),
    ];
    const parts = widgetParts(pieces, page, 'p', 'key');
    expect(parts).toHaveLength(1);
    const [part] = parts;
    expect(part.name).toBe('Button · Monitor');
    expect(part.at).toEqual({ x: 40, y: 60 });
    expect(part.sourceKey).toBe('key');
    const root = part.pieces.find((p) => p.parentId === null);
    expect(root).toMatchObject({ x: 0, y: 0, frameId: COMPONENT_FRAME_ID });
    // Preview must not look for a placed copy on the live widget.
    expect(root?.origin).toEqual({ widgetType: 'quiz' });
    const label = part.pieces.find((p) => p.kind === 'text');
    expect(label?.parentId).toBe(root?.id);
    expect(label).toMatchObject({ x: 8, y: 4 });
  });

  it('lists a word on its own, but not again inside a part', () => {
    const pieces: SketchPiece[] = [
      text('title', null, 'Cell Structure Check'),
      box('badge', null, { order: 1, style: { bg: 'bg-emerald-100' } }),
      text('live', 'badge', 'Live'),
    ];
    const names = widgetParts(pieces, page, 'p').map((p) => p.name);
    expect(names).toEqual(['Cell Structure Check', 'Live']);
  });

  it('shows a repeated part once', () => {
    const row = (n: string, y: number): SketchPiece[] => [
      box(`b${n}`, null, { y, style: { bg: 'bg-emerald-100' } }),
      text(`t${n}`, `b${n}`, 'Live'),
    ];
    const parts = widgetParts([...row('1', 0), ...row('2', 60)], page, 'p');
    expect(parts).toHaveLength(1);
  });

  it('skips the box that is the whole widget', () => {
    const pieces: SketchPiece[] = [
      box('bg', null, { w: 1000, h: 800, style: { bg: 'bg-white' } }),
      box('card', 'bg', { style: { border: 'border' } }),
    ];
    const parts = widgetParts(pieces, page, 'p');
    expect(parts.map((p) => p.w)).toEqual([100]);
    expect(parts[0].backdrop).toBe('bg-white');
  });

  it('finds a remembered part by id for a drop', () => {
    const parts = widgetParts(
      [box('x', null, { style: { border: 'border' } })],
      page,
      'drop'
    );
    rememberWidgetParts('k', { components: parts, pieces: [] });
    expect(findWidgetPart(parts[0].id)).toBe(parts[0]);
  });
});

describe('widgetParts names and repeats', () => {
  it('names a box with no words by its icon', () => {
    const pieces: SketchPiece[] = [
      box('b', null, { style: { bg: 'bg-white' } }),
      {
        ...base,
        id: 'i',
        parentId: 'b',
        kind: 'icon',
        icon: 'Minus',
      },
    ];
    expect(widgetParts(pieces, page, 'p').map((p) => p.name)).toEqual([
      'Minus',
    ]);
  });

  it('lists a card once when its lone inner box fills it', () => {
    const pieces: SketchPiece[] = [
      box('outer', null, { w: 300, h: 60, style: { bg: 'bg-white' } }),
      box('inner', 'outer', {
        x: 4,
        y: 4,
        w: 292,
        h: 52,
        style: { bg: 'bg-slate-100' },
      }),
      text('t', 'inner', 'Start warm-up'),
    ];
    expect(widgetParts(pieces, page, 'p').map((p) => p.name)).toEqual([
      'Start warm-up',
    ]);
  });
});

describe('widgetParts one piece at a time', () => {
  it('lists every piece on its own, without what is inside it', () => {
    const pieces: SketchPiece[] = [
      box('wrap', null, { x: 10, y: 20, w: 400, h: 200 }),
      box('btn', 'wrap', {
        x: 30,
        y: 40,
        name: 'Button',
        style: { bg: 'bg-brand-blue-primary' },
      }),
      text('label', 'btn', 'Monitor', { x: 8, y: 4 }),
    ];
    const parts = widgetParts(pieces, page, 'p', 'k', true);
    expect(parts.map((p) => [p.name, p.pieces.length, p.at])).toEqual([
      ['Button · Monitor', 1, { x: 40, y: 60 }],
      ['Monitor', 1, { x: 48, y: 64 }],
    ]);
  });
});
