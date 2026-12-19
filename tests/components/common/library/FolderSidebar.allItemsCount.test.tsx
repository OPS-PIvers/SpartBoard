import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';
import type { LibraryFolder } from '@/types';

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

describe('FolderSidebar — "All items" badge count', () => {
  it('sums every folder bucket, not just the unfoldered ("root") bucket', () => {
    render(
      <FolderSidebar
        widget="quiz"
        folders={[makeFolder('f1', 'Unit 2')]}
        selectedFolderId={null}
        onSelectFolder={vi.fn()}
        itemCounts={{ root: 7, f1: 3 }}
      />
    );

    const allItemsRow = screen.getByRole('button', { name: /all items/i });
    expect(
      within(allItemsRow).getByText('10', { selector: 'span' })
    ).toBeInTheDocument();
  });

  it('hides the badge entirely when there are no items at all', () => {
    render(
      <FolderSidebar
        widget="quiz"
        folders={[]}
        selectedFolderId={null}
        onSelectFolder={vi.fn()}
        itemCounts={{}}
      />
    );

    const allItemsRow = screen.getByRole('button', { name: /all items/i });
    expect(within(allItemsRow).queryByText('0')).not.toBeInTheDocument();
  });

  it('matches the single-bucket count when every item is unfoldered', () => {
    render(
      <FolderSidebar
        widget="quiz"
        folders={[]}
        selectedFolderId={null}
        onSelectFolder={vi.fn()}
        itemCounts={{ root: 4 }}
      />
    );

    const allItemsRow = screen.getByRole('button', { name: /all items/i });
    expect(
      within(allItemsRow).getByText('4', { selector: 'span' })
    ).toBeInTheDocument();
  });
});
