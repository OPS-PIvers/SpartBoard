import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EditorHeader } from './EditorHeader';

const base = {
  title: 'Parts of a Plant Cell',
  onTitleChange: vi.fn(),
  titlePlaceholder: 'Untitled activity',
  autosaveStatus: 'idle' as const,
  onRetrySave: vi.fn(),
};

describe('EditorHeader page mode', () => {
  it('shows a back arrow and no close button when opened as a page', () => {
    const onClose = vi.fn();
    render(
      <EditorHeader
        {...base}
        onClose={onClose}
        backLabel="Back to Guided Learning"
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Back to Guided Learning' })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-tour="modal.close"]')).toBeNull();
  });

  it('keeps the close button inside the widget', () => {
    render(<EditorHeader {...base} onClose={vi.fn()} />);
    expect(
      screen.queryByRole('button', { name: 'Back to Guided Learning' })
    ).toBeNull();
    expect(document.querySelector('[data-tour="modal.close"]')).not.toBeNull();
  });
});
