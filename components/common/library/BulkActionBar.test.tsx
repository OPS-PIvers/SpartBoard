import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BulkActionBar } from './BulkActionBar';
import { LibraryBulkSlotContext } from './LibraryBulkSlotContext';

describe('BulkActionBar', () => {
  it('renders into the library header slot, outside the list', () => {
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const { container } = render(
      <LibraryBulkSlotContext.Provider value={slot}>
        <BulkActionBar count={2} onClear={vi.fn()} onDelete={vi.fn()} />
      </LibraryBulkSlotContext.Provider>
    );
    expect(container).toBeEmptyDOMElement();
    expect(slot).toContainElement(
      screen.getByRole('button', { name: 'Delete' })
    );
    slot.remove();
  });

  it('renders in place without a slot', () => {
    const { container } = render(<BulkActionBar count={1} onClear={vi.fn()} />);
    expect(container).toHaveTextContent('1 selected');
  });
});
