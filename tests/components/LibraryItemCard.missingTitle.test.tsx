import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';

import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

describe('LibraryItemCard with a malformed row', () => {
  it('shows Untitled instead of crashing when the title is missing', () => {
    // Firestore stub docs reach the card with no title despite the string type.
    const title = undefined as unknown as string;
    render(
      <DndContext>
        <SortableContext items={['card-1']}>
          <LibraryItemCard id="card-1" title={title} sortable={false} />
        </SortableContext>
      </DndContext>
    );
    expect(screen.getByText('Untitled')).toBeInTheDocument();
  });
});
