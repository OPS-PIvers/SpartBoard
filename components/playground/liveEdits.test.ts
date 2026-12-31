import { describe, expect, it } from 'vitest';
import type { SketchPiece } from '@/functions/src/shared/sketch/types';
import { addedPieces, liveEdits, livePaths } from './liveEdits';

const box = (
  id: string,
  parentId: string | null,
  path: string | undefined,
  more: Partial<SketchPiece> = {}
): SketchPiece =>
  ({
    id,
    frameId: 'f',
    parentId,
    order: 0,
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    kind: 'box',
    origin: { widgetType: 'dice', ...(path ? { path } : {}) },
    ...more,
  }) as SketchPiece;

const text = (id: string, parentId: string, path: string, words: string) =>
  ({
    ...box(id, parentId, path),
    kind: 'text',
    text: words,
    copy: { source: 'new' },
  }) as SketchPiece;

describe('livePaths', () => {
  it('builds each path from its parent Piece down', () => {
    const base = [
      box('root', null, '/0div/1div'),
      box('die', 'root', '0div/2div'),
      text('label', 'die', '#1', 'Roll'),
      text('inner', 'root', '~', 'Hi'),
    ];
    const paths = livePaths(base);
    expect(paths.get('die')).toBe('/0div/1div/0div/2div');
    expect(paths.get('label')).toBe('/0div/1div/0div/2div#1');
    expect(paths.get('inner')).toBe('/0div/1div~');
  });

  it('skips a parent that has no element of its own', () => {
    const base = [
      box('root', null, '/0div'),
      box('mark', 'root', undefined),
      box('dot', 'mark', '3span'),
    ];
    expect(livePaths(base).get('dot')).toBe('/0div/3span');
  });
});

describe('liveEdits', () => {
  const base = [
    box('root', null, '/0div', { w: 240, h: 240 }),
    box('die', 'root', '0div', { x: 8, y: 8, w: 119, h: 119 }),
    box('die2', 'root', '1div', { x: 130, y: 8 }),
    text('label', 'root', '2span', 'Roll Dice'),
  ];

  it('is empty without a baseline', () => {
    expect(liveEdits(undefined, base)).toEqual([]);
  });

  it('sizes, moves, restyles, rewords and hides parts', () => {
    const now = [
      base[0],
      { ...base[1], w: 80, h: 80 },
      { ...base[2], y: 40, style: { bg: 'bg-emerald-600' } },
      { ...base[3], text: 'Roll again' } as SketchPiece,
    ];
    const edits = liveEdits(base, now);
    expect(edits).toEqual([
      {
        id: 'die',
        path: '/0div/0div',
        size: { w: 80, h: 80 },
        move: { dx: 0, dy: 0 },
      },
      expect.objectContaining({
        id: 'die2',
        path: '/0div/1div',
        move: { dx: 0, dy: 32 },
        look: expect.objectContaining({ keys: ['bg'] }) as unknown,
      }),
      { id: 'label', path: '/0div/2span', text: 'Roll again' },
    ]);
    expect(liveEdits(base, now.slice(0, 2))).toEqual(
      expect.arrayContaining([
        { path: '/0div/1div', hide: true },
        { path: '/0div/2span', hide: true },
      ])
    );
  });

  it('empties removed words instead of hiding their element', () => {
    const b = [box('btn', null, '/0button'), text('w', 'btn', '#1', 'Go')];
    expect(liveEdits(b, [b[0]])).toEqual([{ path: '/0button#1', text: '' }]);
  });

  it('lists nothing for an unchanged Frame', () => {
    expect(liveEdits(base, base)).toEqual([]);
  });
});

describe('addedPieces', () => {
  it('lifts a new Piece inside an old one to the Frame, where it shows', () => {
    const base = [box('root', null, '/0div', { x: 10, y: 20 })];
    const now = [
      ...base,
      box('new', 'root', undefined, { x: 5, y: 6 }),
      box('kid', 'new', undefined, { x: 1, y: 1 }),
    ];
    const out = addedPieces(base, now);
    expect(out.map((p) => [p.id, p.parentId, p.x, p.y])).toEqual([
      ['new', null, 15, 26],
      ['kid', 'new', 1, 1],
    ]);
  });
});
