import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { OrderingListInput } from '@/components/quiz/OrderingListInput';
import {
  orderFromSaved,
  startingOrder,
} from '@/components/quiz/orderingListOrder';
import type { QuizPublicQuestion } from '@/types';

const question: QuizPublicQuestion = {
  id: 'qo',
  type: 'Ordering',
  text: 'Put these in order',
  timeLimit: 0,
  orderingItems: ['First', 'Second', 'Third'],
};

describe('OrderingListInput', () => {
  it('shows every item once, in the starting order', () => {
    render(
      <OrderingListInput
        question={question}
        initialOrder={[2, 0, 1]}
        onChange={vi.fn()}
      />
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining('Third'),
      expect.stringContaining('First'),
      expect.stringContaining('Second'),
    ]);
    expect(screen.queryByText('Word Bank')).not.toBeInTheDocument();
  });

  it('wraps an unbreakable long word inside its row', () => {
    const long = 'Supercalifragilisticexpialidocious'.repeat(3);
    render(
      <OrderingListInput
        question={{ ...question, orderingItems: [long, 'B'] }}
        initialOrder={[0, 1]}
        onChange={vi.fn()}
      />
    );
    const label = screen.getByText(long);
    expect(label).toHaveClass('min-w-0', 'wrap-break-word');
  });

  it('moves an item with the arrows and emits the full order', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingListInput
        question={question}
        initialOrder={[2, 0, 1]}
        onChange={onChange}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Move position 2 up' })
    );
    expect(onChange).toHaveBeenLastCalledWith('First|Third|Second');
  });

  it('turns the arrows off when disabled', () => {
    render(
      <OrderingListInput
        question={question}
        initialOrder={[0, 1, 2]}
        onChange={vi.fn()}
        disabled
      />
    );
    expect(
      screen.getByRole('button', { name: 'Move position 2 up' })
    ).toBeDisabled();
  });
});

describe('orderFromSaved / startingOrder', () => {
  const items = ['A', 'B', 'A'];

  it('maps a full saved order to indices, duplicates included', () => {
    expect(orderFromSaved(items, 'A|A|B')).toEqual([0, 2, 1]);
  });

  it('rejects partial or foreign answers', () => {
    expect(orderFromSaved(items, 'A||B')).toBeNull();
    expect(orderFromSaved(items, 'A|B')).toBeNull();
    expect(orderFromSaved(items, 'A|B|C')).toBeNull();
    expect(orderFromSaved(items, null)).toBeNull();
  });

  it('starts from the saved order, else a shuffle of every item', () => {
    expect(startingOrder(items, 'B|A|A', 's')).toEqual([1, 0, 2]);
    expect([...startingOrder(items, null, 's')].sort()).toEqual([0, 1, 2]);
  });

  it('starts the same student on the same order every time', () => {
    const five = ['A', 'B', 'C', 'D', 'E'];
    expect(startingOrder(five, null, 'kid-1:q1')).toEqual(
      startingOrder(five, null, 'kid-1:q1')
    );
    const starts = new Set(
      Array.from({ length: 20 }, (_, i) =>
        startingOrder(five, null, `kid-${i}:q1`).join()
      )
    );
    expect(starts.size).toBeGreaterThan(5);
  });

  it('never starts a fresh list in the published order', () => {
    for (let i = 0; i < 50; i++)
      expect(startingOrder(['A', 'B', 'C'], null, `kid-${i}`)).not.toEqual([
        0, 1, 2,
      ]);
    expect(startingOrder(['A', 'B', 'C'], 'A|B|C', 's')).toEqual([0, 1, 2]);
  });

  it('counts picking an item up and putting it back as an answer', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingListInput
        question={question}
        initialOrder={[2, 0, 1]}
        onChange={onChange}
      />
    );
    screen.getByRole('button', { name: /^Third, position 1/ }).focus();
    await user.keyboard('[Space]');
    await user.keyboard('[Space]');
    await waitFor(() =>
      expect(onChange).toHaveBeenLastCalledWith('Third|First|Second')
    );
  });

  it('makes the move arrows at least 44px wide', () => {
    render(
      <OrderingListInput
        question={question}
        initialOrder={[0, 1, 2]}
        onChange={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Move position 2 up' }).className
    ).toContain('min-w-[44px]');
  });
});
