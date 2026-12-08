import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { Pencil } from 'lucide-react';

import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

function renderCard(props: {
  onClick?: () => void;
  onAction?: () => void;
  selectionMode?: boolean;
  onSelectionToggle?: () => void;
}) {
  render(
    <DndContext>
      <SortableContext items={['card-1']}>
        <LibraryItemCard
          id="card-1"
          title="Test card"
          onClick={props.onClick}
          primaryAction={
            props.onAction
              ? { label: 'Assign', icon: Pencil, onClick: props.onAction }
              : undefined
          }
          selectionMode={props.selectionMode}
          onSelectionToggle={props.onSelectionToggle}
          sortable={false}
        />
      </SortableContext>
    </DndContext>
  );
}

describe('LibraryItemCard row click', () => {
  it('opens the item on a single click, right away', () => {
    const onClick = vi.fn();
    renderCard({ onClick });
    fireEvent.click(screen.getByText('Test card'), { detail: 1 });
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('opens the item once on a double-click', () => {
    const onClick = vi.fn();
    renderCard({ onClick });
    const title = screen.getByText('Test card');
    fireEvent.click(title, { detail: 1 });
    fireEvent.click(title, { detail: 2 });
    fireEvent.doubleClick(title);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks on the row buttons', () => {
    const onClick = vi.fn();
    const onAction = vi.fn();
    renderCard({ onClick, onAction });
    fireEvent.click(screen.getByRole('button', { name: /Assign/ }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('toggles selection instead of opening in select mode', () => {
    const onClick = vi.fn();
    const onSelectionToggle = vi.fn();
    renderCard({ onClick, selectionMode: true, onSelectionToggle });
    fireEvent.click(screen.getByText('Test card'), { detail: 1 });
    expect(onSelectionToggle).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('toggles selection on each click of a quick double-click in select mode', () => {
    const onSelectionToggle = vi.fn();
    renderCard({ onClick: vi.fn(), selectionMode: true, onSelectionToggle });
    const title = screen.getByText('Test card');
    fireEvent.click(title, { detail: 1 });
    fireEvent.click(title, { detail: 2 });
    expect(onSelectionToggle).toHaveBeenCalledTimes(2);
  });
});
