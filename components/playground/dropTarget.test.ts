import { describe, expect, it } from 'vitest';
import { pieceDropTarget } from './dropTarget';

// An Unpacked dialog: the library sits under a full-window overlay that holds the dialog.
const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const drops = [
  { id: 'library', rect: rect(0, 0, 1000, 700) },
  { id: 'sidebar', rect: rect(0, 0, 240, 700) },
  { id: 'overlay', rect: rect(0, 0, 1000, 700) },
  { id: 'dialog', rect: rect(20, 20, 960, 660) },
  { id: 'body', rect: rect(20, 100, 960, 580) },
];
const moving = new Set(['header', 'title']);
const pt = { x: 100, y: 300 };

describe('pieceDropTarget', () => {
  it('drops into the box painted at the pointer, not a smaller one hidden under it', () => {
    const hits = [
      'title',
      'header',
      'label',
      'body',
      'dialog',
      'overlay',
      'sidebar',
      'library',
    ];
    expect(pieceDropTarget(hits, drops, moving, pt)?.id).toBe('body');
  });

  it('skips the moving Piece and passes a leaf to the box under it', () => {
    expect(
      pieceDropTarget(['header', 'label', 'body'], drops, moving, pt)?.id
    ).toBe('body');
  });

  it('passes over a box whose rect misses the pointer', () => {
    const near = [
      { id: 'body', rect: rect(500, 500, 10, 10) },
      ...drops.slice(3, 4),
    ];
    expect(
      pieceDropTarget(['label', 'body', 'dialog'], near, moving, pt)?.id
    ).toBe('dialog');
  });

  it('drops into a box under a label that is not its child', () => {
    expect(
      pieceDropTarget(
        ['label', 'card'],
        [{ id: 'card', rect: rect(0, 0, 500, 500) }],
        moving,
        pt
      )?.id
    ).toBe('card');
  });

  it('drops onto the Frame when nothing but the moving Piece is hit', () => {
    expect(pieceDropTarget(['title', 'x'], drops, moving, pt)).toBe(null);
  });
});
