import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { ToolDockItem } from '@/components/layout/dock/ToolDockItem';
import { FolderItem } from '@/components/layout/dock/FolderItem';
import { SortableFolderWidget } from '@/components/layout/dock/SortableFolderWidget';
import { TOOLS } from '@/config/tools';
import { DEFAULT_GLOBAL_STYLE } from '@/types';

vi.mock('@/context/dashboardCanvasStore', () => ({
  useGlobalStyle: () => DEFAULT_GLOBAL_STYLE,
}));

const noop = vi.fn();
const tool = TOOLS[0];

const items = {
  'dock tool': (isEditMode: boolean) => (
    <ToolDockItem
      tool={tool}
      minimizedWidgets={[]}
      onAdd={noop}
      onRestore={noop}
      onDelete={noop}
      onDeleteAll={noop}
      onRemoveFromDock={noop}
      isEditMode={isEditMode}
      onLongPress={noop}
      globalStyle={DEFAULT_GLOBAL_STYLE}
    />
  ),
  'dock folder': (isEditMode: boolean) => (
    <FolderItem
      folder={{ id: 'f', name: 'Folder', items: ['clock'] }}
      canAccessTool={() => true}
      onAdd={noop}
      onRename={noop}
      onDelete={noop}
      isEditMode={isEditMode}
      onLongPress={noop}
      minimizedWidgetsByType={{} as never}
      onRemoveItem={noop}
      onReorder={noop}
      globalStyle={DEFAULT_GLOBAL_STYLE}
    />
  ),
  'folder tool': (isEditMode: boolean) => (
    <SortableFolderWidget
      type={tool.type}
      tool={tool}
      isEditMode={isEditMode}
      onAdd={noop}
      onRemove={noop}
      onLongPress={noop}
      minimizedCount={0}
    />
  ),
};

describe.each(Object.entries(items))('%s', (_name, element) => {
  const renderItem = (isEditMode: boolean) =>
    render(
      <DndContext>
        <SortableContext items={['f', tool.type]}>
          {element(isEditMode)}
        </SortableContext>
      </DndContext>
    ).container;

  it('is a plain button outside edit mode', () => {
    const container = renderItem(false);
    expect(container.querySelector('[aria-disabled]')).toBeNull();
    expect(container.querySelector('[aria-roledescription]')).toBeNull();
    expect(container.querySelector('button[tabindex="0"]')).not.toBeNull();
  });

  it('is announced as sortable in edit mode', () => {
    const container = renderItem(true);
    expect(
      container.querySelector('[aria-roledescription="sortable"]')
    ).not.toBeNull();
  });
});
