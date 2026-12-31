import { describe, expect, it } from 'vitest';
import type { SketchPiece } from '@/functions/src/shared/sketch/types';
import { clickTarget, drawsBox } from './clickTarget';

const base = { frameId: 'f', order: 0, x: 0, y: 0, w: 10, h: 10 };
const box = (
  id: string,
  parentId: string | null,
  style?: Record<string, string>
): SketchPiece => ({ ...base, id, parentId, kind: 'box', style });
const text = (id: string, parentId: string): SketchPiece => ({
  ...base,
  id,
  parentId,
  kind: 'text',
  text: 'Save',
  copy: { source: 'new' },
});
const icon = (id: string, parentId: string): SketchPiece => ({
  ...base,
  id,
  parentId,
  kind: 'icon',
  icon: 'Rocket',
});

describe('drawsBox', () => {
  it('needs a fill, a border width or a shadow', () => {
    expect(drawsBox(box('a', null))).toBe(false);
    expect(drawsBox(box('a', null, { bg: 'bg-transparent' }))).toBe(false);
    expect(drawsBox(box('a', null, { bg: 'bg-white/0' }))).toBe(false);
    expect(drawsBox(box('a', null, { border: 'border-slate-200' }))).toBe(
      false
    );
    expect(drawsBox(box('a', null, { bg: 'bg-white' }))).toBe(true);
    expect(
      drawsBox(box('a', null, { border: 'border-b border-slate-200' }))
    ).toBe(true);
    expect(drawsBox(box('a', null, { shadow: 'shadow-sm' }))).toBe(true);
    expect(drawsBox(text('t', 'a'))).toBe(true);
  });
});

describe('clickTarget', () => {
  const card = box('card', null, { bg: 'bg-white' });
  const row = box('row', 'card');
  const pill = box('pill', 'row', { bg: 'bg-amber-200' });
  const pillIcon = icon('pillIcon', 'pill');
  const btn = box('btn', 'row', { bg: 'bg-blue-800' });
  const btnIcon = icon('btnIcon', 'btn');
  const btnText = text('btnText', 'btn');
  const pieces = [card, row, pill, pillIcon, btn, btnIcon, btnText];
  const pick = (p: SketchPiece, onEmpty = false, deep = false) =>
    clickTarget(pieces, p, { onEmpty, deep }).id;

  it('selects the button for its icon or label', () => {
    expect(pick(pillIcon)).toBe('pill');
    expect(pick(btnText)).toBe('btn');
    expect(pick(btnIcon)).toBe('btn');
  });

  it('selects exactly what was clicked with Ctrl or Cmd', () => {
    expect(pick(btnText, false, true)).toBe('btnText');
    expect(pick(row, true, true)).toBe('row');
  });

  it('passes an empty spot in an unpainted box to the painted box around it', () => {
    expect(pick(row, true)).toBe('card');
    expect(pick(card, true)).toBe('card');
  });

  it('keeps text that is not inside a painted box', () => {
    const loose = text('loose', 'row');
    expect(
      clickTarget([...pieces, loose], loose, { onEmpty: false, deep: false }).id
    ).toBe('loose');
  });

  it('keeps text in a box with more than a label and an icon', () => {
    const extra = text('extra', 'btn');
    expect(
      clickTarget([...pieces, extra], btnText, { onEmpty: false, deep: false })
        .id
    ).toBe('btnText');
  });
});
