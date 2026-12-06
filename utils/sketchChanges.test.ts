import { describe, expect, it } from 'vitest';
import type { SketchFrame, SketchPiece } from '@/types/sketch';
import {
  frameChangeState,
  frameChangesText,
  pieceChanges,
  piecesFingerprint,
  unpackBase,
} from './sketchChanges';

const box = (id: string, over: Partial<SketchPiece> = {}): SketchPiece =>
  ({
    id,
    frameId: 'f',
    parentId: null,
    order: 0,
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    kind: 'box',
    ...over,
  }) as SketchPiece;

const text = (id: string, words: string, over: Partial<SketchPiece> = {}) =>
  ({
    ...box(id),
    kind: 'text',
    text: words,
    copy: { source: 'new' },
    ...over,
  }) as SketchPiece;

const BASE: SketchPiece[] = [
  box('card', {
    x: 10,
    y: 20,
    w: 200,
    h: 120,
    style: { bg: 'bg-red-50', border: 'border-2 border-red-200' },
    origin: {
      widgetType: 'lunchCount',
      file: 'components/widgets/LunchCount/Widget.tsx',
    },
  }),
  text('title', 'Hot lunch', {
    parentId: 'card',
    x: 8,
    y: 8,
    w: 120,
    h: 16,
    style: { textSize: 'text-xs' },
  }),
  text('menu', 'Chicken patty', { parentId: 'card', x: 8, y: 30, order: 1 }),
  box('gone', { x: 300, y: 20 }),
  box('gone-child', { parentId: 'gone', x: 4, y: 4 }),
];

describe('pieceChanges', () => {
  it('finds nothing when nothing changed', () => {
    expect(pieceChanges(BASE, BASE)).toEqual([]);
  });

  it('lists text, style, size and an own move with Frame positions', () => {
    const now = BASE.map((p) =>
      p.id === 'title'
        ? ({
            ...p,
            text: 'Hot Lunch',
            x: 16,
            w: 140,
            style: { textSize: 'text-sm' },
          } as SketchPiece)
        : p
    );
    const [c] = pieceChanges(BASE, now);
    expect(c).toMatchObject({
      type: 'changed',
      id: 'title',
      what: 'Text "Hot lunch"',
    });
    // The card's 2px border offsets its children.
    expect(c.at).toEqual({ x: 28, y: 30, w: 140, h: 16 });
    expect(c.details).toEqual([
      'text "Hot lunch" → "Hot Lunch"',
      'text size text-xs → text-sm',
      'moved 8 right: x 20 → 28, y 30 → 30',
      'size 120×16 → 140×16',
    ]);
  });

  it('reports a moved parent once, not its children', () => {
    const now = BASE.map((p) => (p.id === 'card' ? { ...p, y: 60 } : p));
    const changes = pieceChanges(BASE, now);
    expect(changes.map((c) => c.id)).toEqual(['card']);
    expect(changes[0].file).toBe('components/widgets/LunchCount/Widget.tsx');
    expect(changes[0].details).toEqual(['moved 40 down: x 10 → 10, y 20 → 60']);
  });

  it('lists only the top of a removed group, and added Pieces', () => {
    const now = [
      ...BASE.filter((p) => !p.id.startsWith('gone')),
      text('new', 'Bento', { x: 300, y: 200 }),
    ];
    const changes = pieceChanges(BASE, now);
    expect(changes.map((c) => [c.type, c.id])).toEqual([
      ['removed', 'gone'],
      ['added', 'new'],
    ]);
    expect(changes[0].at).toEqual({ x: 300, y: 20, w: 100, h: 50 });
  });

  it('names a layer move among siblings and a new parent', () => {
    const now = BASE.map((p) =>
      p.id === 'title'
        ? { ...p, order: 2 }
        : p.id === 'gone-child'
          ? { ...p, parentId: 'card' }
          : p
    );
    const changes = pieceChanges(BASE, now);
    expect(changes.find((c) => c.id === 'title')?.details).toEqual([
      'brought forward',
    ]);
    expect(changes.find((c) => c.id === 'gone-child')?.details[0]).toBe(
      'moved out of Box [gone] into Box [card]'
    );
  });
});

describe('layer order', () => {
  const row = ['a', 'b', 'c'].map((id, i) =>
    box(id, { parentId: 'card', order: i })
  );
  const base = [BASE[0], ...row];

  it('names only the layer that moved when one goes from first to last', () => {
    const now = base.map((p) => (p.id === 'a' ? { ...p, order: 3 } : p));
    expect(pieceChanges(base, now).map((c) => [c.id, c.details])).toEqual([
      ['a', ['brought forward']],
    ]);
  });

  it('reports no reorder for siblings when one layer leaves the parent', () => {
    const now = base.map((p) => (p.id === 'a' ? { ...p, parentId: null } : p));
    expect(pieceChanges(base, now).map((c) => c.id)).toEqual(['a']);
  });

  it('lists only the top of an added group', () => {
    const now = [
      ...base,
      box('n', { x: 400 }),
      box('n-kid', { parentId: 'n' }),
    ];
    expect(pieceChanges(base, now).map((c) => c.id)).toEqual(['n']);
  });
});

describe('frameChangesText', () => {
  const frame = (unpack: object): SketchFrame =>
    ({
      id: 'f',
      name: 'Frame 1',
      x: 0,
      y: 0,
      w: 400,
      h: 300,
      showChrome: true,
      showSettings: false,
      sizesDesignedAt: [],
      content: {
        kind: 'widget',
        widgetType: 'lunchCount',
        fixture: 'typical',
        unpack,
      },
    }) as SketchFrame;

  it('lists numbered changes with piece ids', () => {
    const now = BASE.map((p) =>
      p.id === 'menu' ? ({ ...p, text: 'Pizza' } as SketchPiece) : p
    );
    const f = frame({
      state: 'open',
      fingerprint: 'x',
      base: unpackBase(BASE),
    });
    const out = frameChangesText({ pieces: now }, f);
    expect(out).toContain(
      'Frame "Frame 1" [f] is the lunchCount widget taken apart into Pieces. 1 change from the live widget.'
    );
    expect(out).toContain(
      '1. Changed Text "Chicken patty" [menu], now at x 20, y 52, 100×50:\n   - text "Chicken patty" → "Pizza"'
    );
  });

  it('says when nothing changed, and when the original was not kept', () => {
    const fp = piecesFingerprint(BASE);
    expect(
      frameChangeState(
        { pieces: BASE },
        frame({ state: 'open', fingerprint: fp })
      )
    ).toEqual({ kind: 'none' });
    expect(
      frameChangeState(
        { pieces: BASE.slice(1) },
        frame({ state: 'open', fingerprint: fp })
      )
    ).toEqual({ kind: 'unknown' });
  });

  it('keeps no pictures in the baseline and drops one too large', () => {
    const pic = box('p', {
      picture: 'data:image/png;base64,AAAA',
    });
    expect(unpackBase([pic])?.[0]).not.toHaveProperty('picture');
    const big = Array.from({ length: 3000 }, (_, i) =>
      text(`t${i}`, 'x'.repeat(60))
    );
    expect(unpackBase(big)).toBeUndefined();
  });
});
