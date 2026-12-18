import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { LibraryFolder } from '@/types';
import { FolderTree } from '@/components/common/library/FolderTree';

vi.mock('@dnd-kit/core', () => ({
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
  useDraggable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    isDragging: false,
  }),
}));

const makeFolder = (overrides: Partial<LibraryFolder> = {}): LibraryFolder => ({
  id: 'folder-1',
  name: 'My Folder',
  parentId: null,
  order: 0,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  ...overrides,
});

const defaultProps = {
  folders: [makeFolder()],
  parentId: null as string | null,
  depth: 0,
  selectedFolderId: null as string | null,
  onSelectFolder: vi.fn(),
  expanded: {} as Record<string, boolean>,
  onToggleExpanded: vi.fn(),
  openMenuId: null as string | null,
  onOpenMenu: vi.fn(),
  renamingId: 'folder-1', // Start with the folder in rename mode
  onStartRename: vi.fn(),
  onCommitRename: vi.fn(),
  onCancelRename: vi.fn(),
  onRequestDelete: vi.fn(),
  onCreateChild: vi.fn(),
  onMoveToRoot: vi.fn(),
  enableDrop: false,
};

describe('FolderTree — RenameInput stale-closure Escape bug', () => {
  it('does NOT call onCommitRename when Escape cancels an in-progress rename', async () => {
    const onCommitRename = vi.fn();
    const onCancelRename = vi.fn();

    render(
      <FolderTree
        {...defaultProps}
        onCommitRename={onCommitRename}
        onCancelRename={onCancelRename}
      />
    );

    const input = screen.getByRole('textbox');
    expect(input).toBeInTheDocument();

    await userEvent.clear(input);
    await userEvent.type(input, 'Edited Name');

    act(() => {
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
      fireEvent.blur(input);
    });

    expect(onCancelRename).toHaveBeenCalledTimes(1);

    expect(onCommitRename).not.toHaveBeenCalled();
  });

  it('DOES call onCommitRename when Enter confirms a rename', async () => {
    const onCommitRename = vi.fn();
    const onCancelRename = vi.fn();

    render(
      <FolderTree
        {...defaultProps}
        onCommitRename={onCommitRename}
        onCancelRename={onCancelRename}
      />
    );

    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, 'New Name');

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(onCommitRename).toHaveBeenCalledWith('folder-1', 'New Name');
    expect(onCancelRename).not.toHaveBeenCalled();
  });

  it('DOES call onCommitRename on blur when the name changed (normal focus-loss)', async () => {
    const onCommitRename = vi.fn();
    const onCancelRename = vi.fn();

    render(
      <FolderTree
        {...defaultProps}
        onCommitRename={onCommitRename}
        onCancelRename={onCancelRename}
      />
    );

    const input = screen.getByRole('textbox');
    await userEvent.clear(input);
    await userEvent.type(input, 'Focus Loss Name');

    fireEvent.blur(input);

    expect(onCommitRename).toHaveBeenCalledWith('folder-1', 'Focus Loss Name');
    expect(onCancelRename).not.toHaveBeenCalled();
  });
});
