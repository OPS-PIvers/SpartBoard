import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  DndContext,
  KeyboardSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { BoardCard } from '@/components/boardsModal/BoardCard';
import { CollectionCard } from '@/components/boardsModal/CollectionCard';
import { CollectionTree } from '@/components/boardsModal/CollectionTree';
import { StudentChip } from '@/components/widgets/random/StudentChip';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import type { Collection, Dashboard } from '@/types';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ pinBoard: vi.fn(), unpinBoard: vi.fn() }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => false }),
}));

const Dnd = ({ children }: { children: React.ReactNode }) => {
  const sensors = useSensors(useSensor(KeyboardSensor));
  return <DndContext sensors={sensors}>{children}</DndContext>;
};

const pressEnter = (el: Element) =>
  fireEvent.keyDown(el, { key: 'Enter', code: 'Enter' });
const pressSpace = (el: Element) =>
  fireEvent.keyDown(el, { key: ' ', code: 'Space' });

const board: Dashboard = {
  id: 'b1',
  name: 'Period 3',
  background: 'bg-slate-800',
  widgets: [],
  createdAt: 0,
};

const collection = {
  id: 'c1',
  name: 'Science',
  parentCollectionId: null,
  order: 0,
  createdAt: 0,
} as unknown as Collection;

const cardProps = {
  isSelected: false,
  canShare: true,
  onToggleSelect: vi.fn(),
  onContextMenu: vi.fn(),
  onEdit: vi.fn(),
  onDuplicate: vi.fn(),
  onShare: vi.fn(),
};

const cases = [
  {
    name: 'board card',
    inner: 'Edit board',
    card: /Period 3/,
    element: (open: () => void) => (
      <BoardCard {...cardProps} board={board} onClick={open} />
    ),
  },
  {
    name: 'folder card',
    inner: 'Edit Folder',
    card: /Science/,
    element: (open: () => void) => (
      <CollectionCard
        {...cardProps}
        collection={collection}
        childCollectionsCount={0}
        childBoardsCount={0}
        onClick={open}
      />
    ),
  },
  {
    name: 'folder tree row',
    inner: 'Collapse',
    card: /Science/,
    element: (open: () => void) => (
      <CollectionTree
        onOpenBoard={vi.fn()}
        collections={[
          collection,
          { ...collection, id: 'c2', name: 'Labs', parentCollectionId: 'c1' },
        ]}
        boards={[]}
        selectedCollectionId="other"
        onSelectCollection={(id) => {
          if (id === 'c1') open();
        }}
      />
    ),
  },
];

describe.each(cases)('$name keyboard', ({ element, inner, card }) => {
  const setup = () => {
    const open = vi.fn();
    render(<Dnd>{element(open)}</Dnd>);
    const target = screen
      .getAllByRole('button', { name: card })
      .find((el) => el.hasAttribute('aria-roledescription'));
    if (!target) throw new Error('card not found');
    return { open, target };
  };

  it('leaves Enter and Space on an inner button to the button', () => {
    setup();
    const button = screen.getByRole('button', {
      name: inner,
      hidden: true,
    });
    expect(pressEnter(button)).toBe(true);
    expect(pressSpace(button)).toBe(true);
  });

  it('opens on Enter', () => {
    const { open, target } = setup();
    expect(pressEnter(target)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('keeps Space for keyboard drag', () => {
    const { open, target } = setup();
    expect(pressSpace(target)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });
});

describe('All Boards row', () => {
  it('is a focusable button that selects the root', () => {
    const select = vi.fn();
    render(
      <Dnd>
        <CollectionTree
          onOpenBoard={vi.fn()}
          collections={[]}
          boards={[]}
          selectedCollectionId="c1"
          onSelectCollection={select}
        />
      </Dnd>
    );
    const row = screen.getByRole('button', { name: /All Boards/ });
    expect(row).toHaveAttribute('tabindex', '0');
    pressEnter(row);
    pressSpace(row);
    expect(select.mock.calls).toEqual([[null], [null]]);
  });
});

describe('student chip', () => {
  it('leaves Enter on the lock button to the button and drags from the chip', () => {
    render(
      <Dnd>
        <StudentChip
          name="Ada"
          dragId="ada"
          sourceZoneId="z"
          locked={false}
          onToggleLock={vi.fn()}
        />
      </Dnd>
    );
    const lock = screen.getByRole('button', { name: 'Lock Ada' });
    expect(pressEnter(lock)).toBe(true);
    const chip = lock.parentElement;
    if (!chip) throw new Error('chip not found');
    expect(pressEnter(chip)).toBe(false);
  });
});

describe('library card', () => {
  const renderGrid = (locked: boolean) =>
    render(
      <LibraryGrid
        items={[{ id: 'a' }]}
        getId={(i) => i.id}
        reorderLocked={locked}
        reorderLockedReason="Clear search to reorder"
        renderCard={(item) => (
          <LibraryItemCard
            key={item.id}
            id={item.id}
            title="Unit 4 quiz"
            primaryAction={{ label: 'Assign', onClick: vi.fn() }}
          />
        )}
      />
    );

  it('leaves Enter and Space on an inner button to the button', () => {
    renderGrid(false);
    const assign = screen.getByRole('button', { name: 'Assign' });
    expect(pressEnter(assign)).toBe(true);
    expect(pressSpace(assign)).toBe(true);
  });

  it('is named by its title and described by the drag hint', () => {
    renderGrid(false);
    const card = screen.getByRole('button', { name: 'Unit 4 quiz' });
    expect(card).toHaveAccessibleDescription(/Drag to reorder/);
    expect(card).toHaveAccessibleDescription(/press the space bar/);
  });

  it('keeps the locked reason in the description', () => {
    renderGrid(true);
    expect(
      screen.getByRole('button', { name: 'Unit 4 quiz' })
    ).toHaveAccessibleDescription(/Clear search to reorder/);
  });

  const renderOpenable = (props: {
    onClick?: () => void;
    selectionMode?: boolean;
    onSelectionToggle?: () => void;
  }) => {
    render(
      <Dnd>
        <LibraryGrid
          items={[{ id: 'a' }]}
          getId={(i) => i.id}
          renderCard={(item) => (
            <LibraryItemCard
              key={item.id}
              id={item.id}
              title="Unit 4 quiz"
              primaryAction={{ label: 'Assign', onClick: vi.fn() }}
              {...props}
            />
          )}
        />
      </Dnd>
    );
    return screen.getByRole('button', { name: 'Unit 4 quiz' });
  };

  it('opens on Enter and keeps Space for keyboard drag', () => {
    const open = vi.fn();
    const card = renderOpenable({ onClick: open });
    expect(pressEnter(card)).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    pressSpace(card);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
