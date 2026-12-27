import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import {
  BoardCard,
  BoardCardDragPreview,
} from '@/components/boardsModal/BoardCard';
import { CollectionCard } from '@/components/boardsModal/CollectionCard';
import { SubSharesPanel } from '@/components/boardsModal/SubSharesPanel';
import { ShareWithSubModal } from '@/components/share/ShareWithSubModal';
import type { Collection, Dashboard, SharedCollection } from '@/types';

const boards = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    pinBoard: vi.fn(),
    unpinBoard: vi.fn(),
    dashboards: boards.list,
    collectionsApi: { collections: [] },
    rosters: [],
    addToast: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({ useAdminBuildings: () => [] }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    selectedBuildings: [],
    canAccessFeature: () => false,
  }),
}));

const board = (id: string, widgets: number, collectionId?: string) =>
  ({
    id,
    name: 'Period 3',
    background: 'bg-slate-800',
    widgets: Array.from({ length: widgets }, (_, i) => ({ id: `w${i}` })),
    createdAt: 0,
    collectionId,
  }) as unknown as Dashboard;
const folder = { id: 'c1', name: 'Biology' } as unknown as Collection;
const cardHandlers = {
  isSelected: false,
  canShare: true,
  onClick: vi.fn(),
  onToggleSelect: vi.fn(),
  onContextMenu: vi.fn(),
  onEdit: vi.fn(),
  onDuplicate: vi.fn(),
  onShare: vi.fn(),
};
const share = (n: number) =>
  ({
    shareId: 's1',
    kind: 'collection',
    collection: { name: 'Biology' },
    boardIds: Array.from({ length: n }, (_, i) => `b${i}`),
    expiresAt: 1,
  }) as unknown as SharedCollection;

const textOf = (ui: React.ReactElement) => {
  const { baseElement, unmount } = render(<DndContext>{ui}</DndContext>);
  const text = baseElement.textContent ?? '';
  unmount();
  return text;
};

describe('counts on boards and folders', () => {
  it.each([
    [1, '1 widget ·'],
    [2, '2 widgets ·'],
    [0, '0 widgets ·'],
  ])('a board card with %i widgets', (n, words) => {
    expect(
      textOf(<BoardCard board={board('b1', n)} {...cardHandlers} />)
    ).toContain(words);
  });

  it('the dragged card says 1 widget', () => {
    const text = textOf(<BoardCardDragPreview board={board('b1', 1)} />);
    expect(text).toContain('1 widget');
    expect(text).not.toContain('1 widgets');
  });

  it.each([
    [1, 1, '1 folder · 1 board'],
    [2, 3, '2 folders · 3 boards'],
  ])('a folder card with %i folders and %i boards', (folders, n, words) => {
    const text = textOf(
      <CollectionCard
        collection={folder}
        childCollectionsCount={folders}
        childBoardsCount={n}
        {...cardHandlers}
      />
    );
    expect(text).toContain(words);
    if (n === 1) expect(text).not.toContain('1 boards');
  });

  it.each([
    [1, '1 board · '],
    [2, '2 boards · '],
  ])('a sub share with %i boards', (n, words) => {
    expect(
      textOf(
        <SubSharesPanel
          shares={[share(n)]}
          busyShareId={null}
          onCopyLink={vi.fn()}
          onUpdateNow={vi.fn()}
          onExtend={vi.fn()}
          onEnd={vi.fn()}
        />
      )
    ).toContain(words);
  });

  it('sharing a folder of one board with a sub', () => {
    boards.list = [board('b1', 0, 'c1')];
    expect(
      textOf(
        <ShareWithSubModal
          isOpen
          target={{ kind: 'collection', collection: folder }}
          existingShares={[]}
          onClose={vi.fn()}
        />
      )
    ).toMatch(/1 board in \d+ groups?\./);
  });
});
