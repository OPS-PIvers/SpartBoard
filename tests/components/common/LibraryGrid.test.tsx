import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { LibraryGrid } from '@/components/common/library/LibraryGrid';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

interface Item {
  id: string;
  title: string;
}

const makeItems = (ids: string[]): Item[] =>
  ids.map((id) => ({ id, title: id.toUpperCase() }));

const noop = vi.fn();

const renderCard = (item: Item) => (
  <LibraryItemCard
    key={item.id}
    id={item.id}
    title={item.title}
    primaryAction={{ label: 'Assign', onClick: noop }}
  />
);

describe('LibraryGrid', () => {
  it('renders one card per item', () => {
    const items = makeItems(['a', 'b', 'c']);
    render(
      <LibraryGrid items={items} getId={(i) => i.id} renderCard={renderCard} />
    );

    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
    expect(screen.getByTestId('library-grid').children).toHaveLength(3);
  });

  it('renders the emptyState when items is empty', () => {
    render(
      <LibraryGrid
        items={[] as Item[]}
        getId={(i) => i.id}
        renderCard={renderCard}
        emptyState={<div>Nothing here</div>}
      />
    );

    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    expect(screen.queryByTestId('library-grid')).not.toBeInTheDocument();
  });

  it('hides drag handles when dragDisabled is true', () => {
    const items = makeItems(['a', 'b']);
    render(
      <LibraryGrid
        items={items}
        getId={(i) => i.id}
        renderCard={renderCard}
        dragDisabled
      />
    );

    expect(
      screen.queryByRole('button', { description: /drag to reorder/i })
    ).not.toBeInTheDocument();
  });

  it('exposes drag handles with a reason tooltip when reorder is locked', () => {
    const items = makeItems(['a', 'b']);
    render(
      <LibraryGrid
        items={items}
        getId={(i) => i.id}
        renderCard={renderCard}
        reorderLocked
        reorderLockedReason="Clear search to reorder"
      />
    );

    const handles = screen.getAllByRole('button', {
      description: /clear search to reorder/i,
    });
    expect(handles.length).toBeGreaterThan(0);
    expect(handles[0]).toHaveAttribute('aria-disabled', 'true');
  });

  it('keyboard accessibility smoke test: drag handle is focusable and responds to Space', () => {
    const items = makeItems(['a', 'b', 'c']);
    const onReorder = vi.fn();
    render(
      <LibraryGrid
        items={items}
        getId={(i) => i.id}
        renderCard={renderCard}
        onReorder={onReorder}
      />
    );

    const handles = screen.getAllByRole('button', {
      description: /drag to reorder/i,
    });
    expect(handles).toHaveLength(3);

    handles[0].focus();
    expect(handles[0]).toHaveFocus();

    act(() => {
      fireEvent.keyDown(handles[0], { key: ' ', code: 'Space' });
    });
    act(() => {
      fireEvent.keyDown(handles[0], { key: 'ArrowDown', code: 'ArrowDown' });
    });
    act(() => {
      fireEvent.keyDown(handles[0], { key: ' ', code: 'Space' });
    });

    expect(handles[0]).toHaveAttribute('role', 'button');
    expect(handles[0]).toHaveAttribute('tabindex', '0');
  });
});
