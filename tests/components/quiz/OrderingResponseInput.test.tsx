/**
 * Standalone unit tests for OrderingResponseInput. Covers the tap-to-place
 * flow, hydration from saved answers, slot-to-slot moves via the up/down
 * arrows, and reset.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { OrderingResponseInput } from '@/components/quiz/OrderingResponseInput';
import type { QuizPublicQuestion } from '@/types';

function makeQuestion(orderingItems: string[]): QuizPublicQuestion {
  return {
    id: 'qo',
    type: 'Ordering',
    text: 'Put these in order',
    timeLimit: 0,
    orderingItems,
  };
}

describe('OrderingResponseInput', () => {
  it('renders all items as bank chips and empty slots', () => {
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={makeQuestion(['First', 'Second', 'Third'])}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    // Three bank chips render as draggable buttons.
    expect(
      screen.getByRole('button', { name: /First, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Second, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Third, in word bank/ })
    ).toBeInTheDocument();
    // Three empty slot drop zones render with their position aria-labels.
    expect(
      screen.getByRole('button', { name: /Empty drop zone, position 1/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Empty drop zone, position 2/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Empty drop zone, position 3/ })
    ).toBeInTheDocument();
  });

  it('serializes pipe-joined items in slot order on tap-to-place', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={makeQuestion(['A', 'B', 'C'])}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: /A, in word bank/ }));
    await user.click(
      screen.getByRole('button', { name: /Empty drop zone, position 1/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('A||');

    await user.click(screen.getByRole('button', { name: /B, in word bank/ }));
    await user.click(
      screen.getByRole('button', { name: /Empty drop zone, position 2/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('A|B|');

    await user.click(screen.getByRole('button', { name: /C, in word bank/ }));
    await user.click(
      screen.getByRole('button', { name: /Empty drop zone, position 3/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('A|B|C');
  });

  it('hydrates from a saved answer so placed chips render in their slots', () => {
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={makeQuestion(['A', 'B', 'C'])}
        savedAnswer="C|A|B"
        onChange={onChange}
      />
    );
    expect(
      screen.getByRole('button', { name: /C, position 1/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /A, position 2/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /B, position 3/ })
    ).toBeInTheDocument();
  });

  it('the up arrow swaps a slot with the one above and emits the new order', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={makeQuestion(['A', 'B', 'C'])}
        savedAnswer="A|B|C"
        onChange={onChange}
      />
    );
    // Move position-2 (B) up → expected order A,C,B... no wait, A,B,C with
    // B moved up = B,A,C. Confirm:
    await user.click(
      screen.getByRole('button', { name: /Move position 2 up/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('B|A|C');
  });

  it('reset returns every placed item to the bank and emits all-empty', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={makeQuestion(['A', 'B', 'C'])}
        savedAnswer="A|B|C"
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(onChange).toHaveBeenLastCalledWith('||');
    // All three items are back in the bank.
    expect(
      screen.getByRole('button', { name: /A, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /B, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /C, in word bank/ })
    ).toBeInTheDocument();
  });
  it('enlarges an item picture without picking the item', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={{
          ...makeQuestion(['First', 'Second']),
          orderingImages: ['https://img.test/1.png', ''],
        }}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Enlarge picture: Second/ })
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Enlarge picture: First' })
    );
    const dialog = screen.getByRole('dialog', { name: 'First' });
    expect(dialog.querySelector('img')).toHaveAttribute(
      'src',
      'https://img.test/1.png'
    );
    expect(
      screen.getByRole('button', { name: /First, in word bank/ })
    ).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Close image' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('OrderingResponseInput undo reset', () => {
  const q = () => makeQuestion(['A', 'B', 'C']);

  it('Undo brings both placements back and emits them', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <OrderingResponseInput
        question={q()}
        savedAnswer="A|B|"
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(onChange).toHaveBeenLastCalledWith('||');
    await user.click(screen.getByRole('button', { name: 'Undo reset' }));
    expect(onChange).toHaveBeenLastCalledWith('A|B|');
    expect(
      screen.getByRole('button', { name: /A, position 1/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /B, position 2/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
  });

  it('a new placement after Reset turns Undo back into Reset', async () => {
    const user = userEvent.setup();
    render(
      <OrderingResponseInput
        question={q()}
        savedAnswer="A|B|"
        onChange={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(
      screen.getByRole('button', { name: 'Undo reset' })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /C, in word bank/ }));
    await user.click(
      screen.getByRole('button', { name: /Empty drop zone, position 1/ })
    );
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reset all placements' })
    ).toBeInTheDocument();
  });

  it('Reset with nothing placed does not offer Undo', async () => {
    const user = userEvent.setup();
    render(
      <OrderingResponseInput
        question={q()}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
  });
});

describe('OrderingResponseInput bank order', () => {
  const items = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const bankOrder = () =>
    screen
      .getAllByRole('button', { name: /in word bank/ })
      .map((b) => b.getAttribute('aria-label'));

  it('keeps the same bank order on remount', () => {
    const view = render(
      <OrderingResponseInput
        question={makeQuestion(items)}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const first = bankOrder();
    view.unmount();
    for (let i = 0; i < 3; i++) {
      const again = render(
        <OrderingResponseInput
          question={makeQuestion(items)}
          savedAnswer={null}
          onChange={vi.fn()}
        />
      );
      expect(bankOrder()).toEqual(first);
      again.unmount();
    }
  });

  it('keeps the remaining bank order when saved items are placed', () => {
    const view = render(
      <OrderingResponseInput
        question={makeQuestion(items)}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const full = bankOrder().map((l) => (l ?? '').split(',')[0]);
    view.unmount();
    render(
      <OrderingResponseInput
        question={makeQuestion(items)}
        savedAnswer="A|B"
        onChange={vi.fn()}
      />
    );
    const rest = bankOrder().map((l) => (l ?? '').split(',')[0]);
    expect(rest).toEqual(full.filter((x) => x !== 'A' && x !== 'B'));
  });
});

describe('OrderingResponseInput per-student bank', () => {
  it('gives different students different bank orders', () => {
    const items = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const orders = new Set<string>();
    for (const seed of ['s1', 's2', 's3', 's4']) {
      const view = render(
        <OrderingResponseInput
          question={makeQuestion(items)}
          savedAnswer={null}
          onChange={vi.fn()}
          shuffleSeed={seed}
        />
      );
      orders.add(
        screen
          .getAllByRole('button', { name: /in word bank/ })
          .map((b) => b.getAttribute('aria-label'))
          .join('|')
      );
      view.unmount();
    }
    expect(orders.size).toBeGreaterThan(1);
  });
});
