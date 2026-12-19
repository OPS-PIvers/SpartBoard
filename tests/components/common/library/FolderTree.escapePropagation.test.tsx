import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  cleanup,
  screen,
  fireEvent,
  act,
} from '@testing-library/react';
import type { LibraryFolder } from '@/types';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';

vi.mock('@dnd-kit/core', () => ({
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
}));

const makeFolder = (id: string, name: string): LibraryFolder => ({
  id,
  name,
  parentId: null,
  order: 0,
  createdAt: 0,
});

afterEach(cleanup);

describe('FolderTree — overflow menu Escape does not leak to window-level handlers', () => {
  it('closes the menu on Escape and stops propagation before it reaches window listeners', () => {
    render(
      <FolderSidebar
        widget="quiz"
        folders={[makeFolder('f1', 'Unit 2')]}
        selectedFolderId={null}
        onSelectFolder={vi.fn()}
        itemCounts={{}}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Actions for Unit 2' }));
    expect(
      screen.getByRole('menuitem', { name: 'Rename' })
    ).toBeInTheDocument();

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

      expect(
        screen.queryByRole('menuitem', { name: 'Rename' })
      ).not.toBeInTheDocument();
      expect(windowKeydownSpy).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', windowKeydownSpy);
    }
  });
});
