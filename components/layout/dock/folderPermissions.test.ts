import { describe, it, expect } from 'vitest';
import {
  shouldShowFolder,
  reorderPreservingHidden,
  reorderDockItemsPreservingHidden,
  dockItemId,
  isDockItemVisible,
} from './folderPermissions';
import type { DockItem, WidgetType } from '@/types';

describe('shouldShowFolder', () => {
  it('hides a folder with no items when not in edit mode (Array.prototype.some on [] is always false)', () => {
    expect(shouldShowFolder(false, [], () => true)).toBe(false);
  });

  it('shows a folder with no items while in edit mode, so it stays reachable to populate or delete', () => {
    expect(shouldShowFolder(true, [], () => true)).toBe(true);
  });

  it('shows an all-gated folder while in edit mode, so rename/delete controls stay reachable', () => {
    expect(shouldShowFolder(true, ['clock', 'time-tool'], () => false)).toBe(
      true
    );
  });

  it('hides an all-gated folder when not in edit mode', () => {
    expect(shouldShowFolder(false, ['clock', 'time-tool'], () => false)).toBe(
      false
    );
  });

  it('shows a folder with at least one accessible item regardless of edit mode', () => {
    const canAccessTool = (t: string) => t === 'clock';
    expect(shouldShowFolder(false, ['clock', 'time-tool'], canAccessTool)).toBe(
      true
    );
    expect(shouldShowFolder(true, ['clock', 'time-tool'], canAccessTool)).toBe(
      true
    );
  });

  it('does not throw when items is undefined (legacy/partially-written Firestore doc)', () => {
    expect(() => shouldShowFolder(false, undefined, () => true)).not.toThrow();
    expect(shouldShowFolder(false, undefined, () => true)).toBe(false);
    expect(shouldShowFolder(true, undefined, () => true)).toBe(true);
  });
});

describe('reorderPreservingHidden', () => {
  it('reorders visible items while leaving a hidden item at its original absolute index', () => {
    const result = reorderPreservingHidden(
      ['clock', 'weather', 'time-tool'],
      ['clock', 'time-tool'],
      'time-tool',
      'clock'
    );

    expect(result).toEqual(['time-tool', 'weather', 'clock']);
  });

  it('returns null when the dragged or drop-target type is not currently visible', () => {
    const result = reorderPreservingHidden(
      ['clock', 'weather', 'time-tool'],
      ['clock', 'time-tool'],
      'weather',
      'clock'
    );
    expect(result).toBeNull();
  });

  it('reorders correctly when nothing is hidden (visibleItems === allItems)', () => {
    const result = reorderPreservingHidden(
      ['clock', 'time-tool'],
      ['clock', 'time-tool'],
      'clock',
      'time-tool'
    );
    expect(result).toEqual(['time-tool', 'clock']);
  });
});

describe('reorderDockItemsPreservingHidden', () => {
  const clock: DockItem = { type: 'tool', toolType: 'clock' };
  const weather: DockItem = { type: 'tool', toolType: 'weather' };
  const timeTool: DockItem = { type: 'tool', toolType: 'time-tool' };
  const isVisible = (item: DockItem) =>
    item.type !== 'tool' || item.toolType !== 'weather';

  it('reorders visible entries while leaving a permission-gated tool at its original absolute index', () => {
    const result = reorderDockItemsPreservingHidden(
      [clock, weather, timeTool],
      isVisible,
      'time-tool',
      'clock'
    );
    expect(result?.map(dockItemId)).toEqual(['time-tool', 'weather', 'clock']);
  });

  it('returns null when the dragged or drop-target entry is not currently visible', () => {
    const result = reorderDockItemsPreservingHidden(
      [clock, weather, timeTool],
      isVisible,
      'weather',
      'clock'
    );
    expect(result).toBeNull();
  });

  it('reorders folder ids the same way as tool ids', () => {
    const folderA: DockItem = {
      type: 'folder',
      folder: { id: 'folder-a', name: 'A', items: [] },
    };
    const result = reorderDockItemsPreservingHidden(
      [clock, weather, folderA],
      (item) => item !== weather,
      'folder-a',
      'clock'
    );
    expect(result?.map(dockItemId)).toEqual(['folder-a', 'weather', 'clock']);
  });
});

describe('dockItemId', () => {
  it('reads toolType for a tool entry and folder.id for a folder entry', () => {
    expect(dockItemId({ type: 'tool', toolType: 'clock' })).toBe('clock');
    expect(
      dockItemId({
        type: 'folder',
        folder: { id: 'folder-1', name: 'F', items: [] },
      })
    ).toBe('folder-1');
  });
});

describe('isDockItemVisible', () => {
  const alwaysAccess = () => true;

  it('is visible for a tool present in TOOLS with access', () => {
    const item: DockItem = { type: 'tool', toolType: 'clock' };
    expect(isDockItemVisible(item, false, alwaysAccess)).toBe(true);
  });

  it('is invisible for a tool with access but no longer present in TOOLS (stale/renamed toolType)', () => {
    const item: DockItem = {
      type: 'tool',
      toolType: 'no-longer-a-real-tool' as WidgetType,
    };
    expect(isDockItemVisible(item, false, alwaysAccess)).toBe(false);
  });

  it('is invisible for a tool the user cannot access', () => {
    const item: DockItem = { type: 'tool', toolType: 'clock' };
    expect(isDockItemVisible(item, false, () => false)).toBe(false);
  });

  it('delegates to shouldShowFolder for a folder entry', () => {
    const folderItem: DockItem = {
      type: 'folder',
      folder: { id: 'folder-1', name: 'F', items: [] },
    };
    expect(isDockItemVisible(folderItem, false, alwaysAccess)).toBe(false);
    expect(isDockItemVisible(folderItem, true, alwaysAccess)).toBe(true);
  });
});
