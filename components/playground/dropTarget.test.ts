import { describe, expect, it } from 'vitest';
import type { SketchPiece } from '@/types/sketch';
import { pieceDropTarget } from './dropTarget';

const box = (id: string, parentId: string | null): SketchPiece => ({
  frameId: 'f',
  order: 0,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  id,
  parentId,
  kind: 'box',
});
const text = (id: string, parentId: string): SketchPiece => ({
  ...box(id, parentId),
  kind: 'text',
  text: 'Title',
  copy: { source: 'new' },
});

// An Unpacked dialog: the library sits under a full-window overlay that holds the dialog.
const pieces = [
  box('library', null),
  box('sidebar', 'library'),
  box('overlay', null),
  box('dialog', 'overlay'),
  box('body', 'dialog'),
  box('header', 'dialog'),
  text('title', 'header'),
  text('label', 'body'),
];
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
    expect(pieceDropTarget(pieces, hits, drops, moving, pt)?.id).toBe('body');
  });

  it('skips the moving Piece and walks up from a leaf to its box', () => {
    expect(
      pieceDropTarget(pieces, ['header', 'label', 'body'], drops, moving, pt)
        ?.id
    ).toBe('body');
  });

  it('passes over an ancestor box the pointer is outside of', () => {
    const near = [
      { id: 'body', rect: rect(500, 500, 10, 10) },
      ...drops.slice(3, 4),
    ];
    expect(pieceDropTarget(pieces, ['label'], near, moving, pt)?.id).toBe(
      'dialog'
    );
  });

  it('drops onto the Frame when nothing but the moving Piece is hit', () => {
    expect(pieceDropTarget(pieces, ['title', 'x'], drops, moving, pt)).toBe(
      null
    );
  });
});
