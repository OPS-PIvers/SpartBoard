import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { FolderPickerPopover } from '@/components/common/library/FolderPickerPopover';

afterEach(cleanup);

describe('FolderPickerPopover — Escape does not leak to window-level handlers', () => {
  it('closes on Escape and stops propagation before it reaches window listeners', () => {
    const onClose = vi.fn();

    render(
      <FolderPickerPopover
        folders={[]}
        selectedFolderId={null}
        onSelect={vi.fn()}
        onClose={onClose}
        variant="dialog"
      />
    );

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        })
      );

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });

  it('wins over an outer document Escape listener registered before it mounts', () => {
    const outerClose = vi.fn();
    const outerHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') outerClose();
    };
    document.addEventListener('keydown', outerHandler);
    const onClose = vi.fn();
    render(
      <FolderPickerPopover
        folders={[]}
        selectedFolderId={null}
        onSelect={vi.fn()}
        onClose={onClose}
        variant="dialog"
      />
    );
    try {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        })
      );
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(outerClose).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', outerHandler);
    }
  });
});
