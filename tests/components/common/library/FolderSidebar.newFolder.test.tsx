import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FolderSidebar } from '@/components/common/library/FolderSidebar';

vi.mock('@dnd-kit/core', () => ({
  useDroppable: () => ({ setNodeRef: vi.fn(), isOver: false }),
}));

const defaultProps = {
  widget: 'quiz' as const,
  folders: [],
  selectedFolderId: null as string | null,
  onSelectFolder: vi.fn(),
};

function openNewFolderInput(): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: 'New folder' }));
  return screen.getByPlaceholderText('New folder name');
}

describe('FolderSidebar — NewFolderInput stale-closure Escape bug', () => {
  it('does NOT call onCreateFolder when Escape cancels new-folder creation', async () => {
    const onCreateFolder = vi.fn().mockResolvedValue('new-id');

    render(<FolderSidebar {...defaultProps} onCreateFolder={onCreateFolder} />);

    const input = openNewFolderInput();
    await userEvent.type(input, 'Unwanted Folder');

    act(() => {
      fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
      fireEvent.blur(input);
    });

    expect(onCreateFolder).not.toHaveBeenCalled();
  });

  it('DOES call onCreateFolder when Enter confirms a new folder', async () => {
    const onCreateFolder = vi.fn().mockResolvedValue('new-id');

    render(<FolderSidebar {...defaultProps} onCreateFolder={onCreateFolder} />);

    const input = openNewFolderInput();
    await userEvent.type(input, 'Keepers');

    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(onCreateFolder).toHaveBeenCalledWith('Keepers', null);
  });

  it('DOES call onCreateFolder on blur when a name was typed (normal focus loss)', async () => {
    const onCreateFolder = vi.fn().mockResolvedValue('new-id');

    render(<FolderSidebar {...defaultProps} onCreateFolder={onCreateFolder} />);

    const input = openNewFolderInput();
    await userEvent.type(input, 'Focus Loss Folder');

    fireEvent.blur(input);

    expect(onCreateFolder).toHaveBeenCalledWith('Focus Loss Folder', null);
  });
});
