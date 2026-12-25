import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';
import { findTourAnchor } from '@/components/tours/resolveTourAnchor';
import { tourTypeAttr } from '@/config/tourAnchors';

vi.mock('@dnd-kit/core', () => ({
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
}));

Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 10, 10);

const renderSidebar = () =>
  render(
    <FolderSidebar
      widget="quiz"
      folders={[]}
      selectedFolderId={null}
      onSelectFolder={vi.fn()}
      onCreateFolder={vi.fn()}
      itemCounts={{}}
      anchors={{
        newFolder: tourTypeAttr('quiz-library.folder-new', 'quiz'),
        root: tourTypeAttr('quiz-library.folder-root', 'quiz'),
        newFolderInput: tourTypeAttr('quiz-library.folder-name', 'quiz'),
      }}
    />
  );

describe('FolderSidebar live tour anchors', () => {
  it.each([
    'quiz-library.folder-new',
    'quiz-library.folder-new:quiz',
    'library-shell.new-folder',
  ])('finds New folder by %s', (anchor) => {
    renderSidebar();
    expect(findTourAnchor({ anchor })).toBe(
      screen.getByRole('button', { name: 'New folder' })
    );
  });

  it.each(['quiz-library.folder-root:quiz', 'library-shell.folder-root'])(
    'finds the root row by %s',
    (anchor) => {
      renderSidebar();
      expect(findTourAnchor({ anchor })).toBe(
        screen.getByRole('button', { name: /all items/i })
      );
    }
  );

  it.each(['quiz-library.folder-name:quiz', 'library-shell.new-folder-input'])(
    'finds the name box by %s',
    (anchor) => {
      renderSidebar();
      fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
      expect(findTourAnchor({ anchor })).toBe(screen.getByRole('textbox'));
    }
  );
});
