import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MiniAppManager } from './MiniAppManager';
import { GlobalMiniAppItem, MiniAppItem } from '@/types';

vi.mock('@/hooks/useFolders', () => {
  const state = {
    folders: [],
    loading: false,
    error: null,
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    moveFolder: vi.fn(),
    deleteFolder: vi.fn(),
    moveItem: vi.fn(),
    setFolderColor: vi.fn(),
    reorderEntries: vi.fn(),
  };
  return { useFolders: () => state };
});

vi.mock('@/hooks/useLibraryPlacements', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/hooks/useLibraryPlacements')>();
  const placements = {
    byKey: new Map(),
    loading: false,
    place: vi.fn(),
    unplace: vi.fn(),
  };
  return { ...actual, useLibraryPlacements: () => placements };
});

vi.mock('@/components/common/library/lastLibraryLocation', () => ({
  readLastLibraryLocation: () => Promise.resolve(null),
  saveLastLibraryLocation: vi.fn(),
  resetLastLibraryLocationCache: vi.fn(),
}));

const miniApp: MiniAppItem = {
  id: 'mini-app-1',
  title: 'Class Poll',
  html: '<html><body>Mini app</body></html>',
  createdAt: 1712000000000,
  order: 0,
};

const globalMiniApp: GlobalMiniAppItem = {
  ...miniApp,
  id: 'global-app-1',
  buildings: [],
};

const baseProps = {
  tab: 'library' as const,
  onTabChange: vi.fn(),
  assignments: [],
  onCreate: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onRun: vi.fn(),
  onAssign: vi.fn(),
  onShowAssignments: vi.fn(),
  onReorder: vi.fn(),
  onSaveGlobalToLibrary: vi.fn(),
  savingGlobalId: null,
  onImport: vi.fn(),
  onExport: vi.fn(),
  onArchiveCopyUrl: vi.fn(),
  onArchiveEnd: vi.fn(),
  onArchiveDelete: vi.fn(),
};

describe('MiniAppManager assign controls', () => {
  it('shows an Assign primary action for personal library items', () => {
    render(
      <MiniAppManager
        {...baseProps}
        personalLibrary={[miniApp]}
        globalLibrary={[]}
      />
    );

    expect(
      screen.getAllByRole('button', { name: /assign/i }).length
    ).toBeGreaterThan(0);
  });

  it('exposes Assign on global library items but hides Edit/Delete (read-only view)', async () => {
    const user = userEvent.setup();

    render(
      <MiniAppManager
        {...baseProps}
        personalLibrary={[miniApp]}
        globalLibrary={[globalMiniApp]}
      />
    );

    await user.click(screen.getAllByText('From the district')[0]);

    expect(screen.queryByText('Class Poll')).toBeInTheDocument();
    const cards = screen.getAllByText('Class Poll');
    expect(cards).toHaveLength(1);

    const assignButtons = screen.getAllByRole('button', { name: /assign/i });
    expect(assignButtons.length).toBeGreaterThan(0);

    const moreButton = screen.getByRole('button', { name: 'More actions' });
    await user.click(moreButton);

    const menu = screen.getByRole('menu');
    expect(
      within(menu).queryByRole('menuitem', { name: /edit/i })
    ).not.toBeInTheDocument();
    expect(
      within(menu).queryByRole('menuitem', { name: /delete/i })
    ).not.toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitem', { name: /save to my library/i })
    ).toBeInTheDocument();
  });
});
