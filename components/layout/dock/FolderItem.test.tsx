import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { FolderItem } from './FolderItem';
import type { DockFolder } from '@/types';
import { DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('@/context/dashboardCanvasStore', () => ({
  useGlobalStyle: () => DEFAULT_GLOBAL_STYLE,
}));

const renderFolderItem = (
  props: Partial<React.ComponentProps<typeof FolderItem>> & {
    folder: DockFolder;
    canAccessTool: (type: string) => boolean;
  }
) => {
  const noop = vi.fn();
  return render(
    <DndContext>
      <SortableContext items={[props.folder.id]}>
        <FolderItem
          onAdd={noop}
          onRename={noop}
          onDelete={noop}
          isEditMode={false}
          onLongPress={noop}
          minimizedWidgetsByType={{} as never}
          onRemoveItem={noop}
          onReorder={noop}
          globalStyle={DEFAULT_GLOBAL_STYLE}
          {...props}
        />
      </SortableContext>
    </DndContext>
  );
};

const folder: DockFolder = {
  id: 'folder-1',
  name: 'My Folder',
  items: ['clock', 'time-tool'],
};

describe('FolderItem permission gating', () => {
  it('renders every item when the user can access all of them', () => {
    renderFolderItem({ folder, canAccessTool: () => true });

    fireEvent.click(screen.getByText('My Folder'));

    expect(screen.getByText('Clock')).toBeInTheDocument();
    expect(screen.getByText('Timer')).toBeInTheDocument();
  });

  it('hides a folder item the user can no longer access, mirroring the top-level dock gate', () => {
    renderFolderItem({
      folder,
      canAccessTool: (type) => type !== 'time-tool',
    });

    fireEvent.click(screen.getByText('My Folder'));

    expect(screen.getByText('Clock')).toBeInTheDocument();
    expect(screen.queryByText('Timer')).not.toBeInTheDocument();
  });

  it('does not let onAdd fire for an inaccessible item', () => {
    const onAdd = vi.fn();
    renderFolderItem({
      folder,
      canAccessTool: (type) => type !== 'time-tool',
      onAdd,
    });

    fireEvent.click(screen.getByText('My Folder'));

    const clockButton = screen
      .getByText('Clock')
      .closest('.group\\/item')
      ?.querySelector('button');
    expect(clockButton).toBeTruthy();
    fireEvent.click(clockButton as HTMLButtonElement);
    expect(onAdd).toHaveBeenCalledWith('clock');

    expect(screen.queryByText('Timer')).not.toBeInTheDocument();
    expect(onAdd).not.toHaveBeenCalledWith('time-tool');
  });

  it('shows "Items unavailable" (not the empty-folder placeholder) when every item is gated', () => {
    renderFolderItem({ folder, canAccessTool: () => false });

    fireEvent.click(screen.getByText('My Folder'));

    expect(screen.getByText('Items unavailable')).toBeInTheDocument();
    expect(
      screen.queryByText('Drag items here to add them')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Clock')).not.toBeInTheDocument();
    expect(screen.queryByText('Timer')).not.toBeInTheDocument();
  });

  it('shows the empty-folder placeholder only for a truly empty folder', () => {
    const emptyFolder: DockFolder = {
      id: 'folder-2',
      name: 'Empty',
      items: [],
    };
    renderFolderItem({ folder: emptyFolder, canAccessTool: () => true });

    fireEvent.click(screen.getByText('Empty'));

    expect(screen.getByText('Drag items here to add them')).toBeInTheDocument();
    expect(screen.queryByText('Items unavailable')).not.toBeInTheDocument();
  });

  it('shows the closed-tile FolderPlus icon for an all-gated (populated) folder too, not just a truly empty one', () => {
    const { container } = renderFolderItem({
      folder,
      canAccessTool: () => false,
    });

    const tile = container.querySelector(`[data-folder-id="${folder.id}"]`);
    expect(tile?.querySelector('.lucide-folder-plus')).toBeInTheDocument();
  });

  it('does not show the closed-tile FolderPlus icon when at least one item is visible', () => {
    const { container } = renderFolderItem({
      folder,
      canAccessTool: () => true,
    });

    const tile = container.querySelector(`[data-folder-id="${folder.id}"]`);
    expect(tile?.querySelector('.lucide-folder-plus')).not.toBeInTheDocument();
  });
});
