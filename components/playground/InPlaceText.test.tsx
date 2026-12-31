import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { TextPiece } from '@/functions/src/shared/sketch/types';
import { PieceView } from './PieceView';
import { TextEditContext, type TextEdit } from './textEditing';

const piece: TextPiece = {
  id: 't1',
  frameId: 'f',
  parentId: null,
  order: 0,
  x: 0,
  y: 0,
  w: 200,
  h: 20,
  kind: 'text',
  text: 'Settings go here.',
  copy: { source: 'new' },
};

const draw = (edit: TextEdit | null, onDoubleClick = vi.fn()) =>
  render(
    <TextEditContext.Provider value={edit}>
      <PieceView
        piece={piece}
        childrenOf={() => []}
        inFlow={false}
        onPointerDown={vi.fn()}
        onHover={vi.fn()}
        onDoubleClick={onDoubleClick}
      />
    </TextEditContext.Provider>
  );

describe('typing a text Piece on the canvas', () => {
  it('turns the Piece itself into a focused text box with its words', () => {
    draw({ id: 't1', zoom: 1, onDone: vi.fn() });
    const box = screen.getByRole('textbox', { name: 'Text' });
    expect(box.getAttribute('contenteditable')).toBe('plaintext-only');
    expect(box.textContent).toBe('Settings go here.');
    expect(document.activeElement).toBe(box);
  });

  it('saves the new words when typing ends', () => {
    const onDone = vi.fn();
    draw({ id: 't1', zoom: 1, onDone });
    const box = screen.getByRole('textbox', { name: 'Text' });
    box.textContent = 'Settings show up here.';
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls[0][0]).toBe('t1');
    expect(onDone.mock.calls[0][1]).toBe('Settings show up here.');
  });

  it('saves nothing when the words did not change', () => {
    const onDone = vi.fn();
    draw({ id: 't1', zoom: 1, onDone });
    fireEvent.blur(screen.getByRole('textbox', { name: 'Text' }));
    expect(onDone.mock.calls[0][1]).toBeNull();
  });

  it('ends typing when the page is pressed outside the box', () => {
    const onDone = vi.fn();
    draw({ id: 't1', zoom: 1, onDone });
    fireEvent.pointerDown(document.body);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('draws plain words for another Piece being typed', () => {
    draw({ id: 'other', zoom: 1, onDone: vi.fn() });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Settings go here.')).toBeTruthy();
  });
});
