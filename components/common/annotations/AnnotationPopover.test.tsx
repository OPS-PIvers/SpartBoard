import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AnnotationPopover } from './AnnotationPopover';

const renderEditor = (enterSaves?: boolean) => {
  const onClose = vi.fn();
  render(
    <AnnotationPopover
      label="Highlight"
      view="edit"
      onColor={vi.fn()}
      note="hi"
      onNoteChange={vi.fn()}
      onClose={onClose}
      enterSaves={enterSaves}
    />
  );
  return { onClose, note: screen.getByRole('textbox') };
};

describe('AnnotationPopover note keys', () => {
  it('keeps plain Enter as a new line unless enterSaves is set', () => {
    const { onClose, note } = renderEditor();
    fireEvent.keyDown(note, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(note, { key: 'Enter', ctrlKey: true });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saves on plain Enter with enterSaves, Shift+Enter stays a new line', () => {
    const { onClose, note } = renderEditor(true);
    fireEvent.keyDown(note, { key: 'Enter', shiftKey: true });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(note, { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
