import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BankSlotRow } from '@/components/widgets/QuizWidget/components/BankSlotRow';
import type { QuizBankSlot } from '@/types';

const slot = {
  id: 's1',
  bankTitle: 'Fractions bank',
  count: 3,
} as unknown as QuizBankSlot;

describe('bank slot row keyboard', () => {
  it('selects the slot on Enter and Space', () => {
    const onSelect = vi.fn();
    render(
      <BankSlotRow
        slot={slot}
        eligibleCount={5}
        isSelected={false}
        onSelect={onSelect}
        onRemove={vi.fn()}
        dragHandleAttributes={{}}
        dragHandleListeners={undefined}
      />
    );
    const row = screen.getByRole('button', { name: /Fractions bank/ });
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onSelect.mock.calls).toEqual([['s1'], ['s1']]);
  });

  it('shows the remove button when it has keyboard focus', () => {
    render(
      <BankSlotRow
        slot={slot}
        eligibleCount={5}
        isSelected={false}
        onSelect={vi.fn()}
        onRemove={vi.fn()}
        dragHandleAttributes={{}}
        dragHandleListeners={undefined}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Remove bank slot' })
    ).toHaveClass('focus-visible:opacity-100');
  });
});
