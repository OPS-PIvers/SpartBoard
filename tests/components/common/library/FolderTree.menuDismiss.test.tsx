import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

describe('FolderTree — overflow menu dismissal', () => {
  it('closes the menu on an outside click', () => {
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

    fireEvent.pointerDown(screen.getByRole('button', { name: /all items/i }));

    expect(
      screen.queryByRole('menuitem', { name: 'Rename' })
    ).not.toBeInTheDocument();
  });

  it('closes the menu on Escape', () => {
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

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(
      screen.queryByRole('menuitem', { name: 'Rename' })
    ).not.toBeInTheDocument();
  });
});
