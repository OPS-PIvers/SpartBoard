import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from '@testing-library/react';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

afterEach(cleanup);

describe('LibraryItemCard overflow menu — Escape does not leak to window-level handlers', () => {
  it('closes the menu on Escape and stops propagation before it reaches window listeners', () => {
    const onDelete = vi.fn();

    render(
      <LibraryItemCard
        id="card-1"
        title="Test card"
        sortable={false}
        secondaryActions={[
          { id: 'delete', label: 'Delete', onClick: onDelete },
        ]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    const windowKeydownSpy = vi.fn();
    window.addEventListener('keydown', windowKeydownSpy);

    try {
      act(() => {
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          })
        );
      });

      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });
});
