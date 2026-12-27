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
    expect(
      screen.getByRole('button', { name: /First, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Second, in word bank/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Third, in word bank/ })
    ).toBeInTheDocument();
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

async function tabTo(
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp
): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const el = screen.queryByRole('button', { name });
    if (el && el === document.activeElement) return;
    await user.tab();
  }
  throw new Error(`Tab never reached ${String(name)}`);
}

const liveLine = () =>
  document.querySelector('p[aria-live="polite"]')?.textContent;

describe('OrderingResponseInput keyboard', () => {
  const question = makeQuestion(['Alpha', 'Beta']);
  const bankAlpha = /Alpha, in word bank/;
  const bankBeta = /Beta, in word bank/;
  const empty1 = /Empty drop zone, position 1/;
  const empty2 = /Empty drop zone, position 2/;
  const steps = [
    bankAlpha,
    empty1,
    /^Alpha, position 1/,
    empty2,
    /^Alpha, position 2/,
    /^Alpha, position 2/,
    bankBeta,
    empty1,
  ];
  const expected = ['Alpha|', '|Alpha', '|', 'Beta|'];

  const answersByClick = async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const view = render(
      <OrderingResponseInput
        question={question}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    for (const name of steps)
      await user.click(screen.getByRole('button', { name }));
    view.unmount();
    return onChange.mock.calls.map((c) => c[0] as string);
  };

  it.each(['{Enter}', ' '])(
    'places, moves and returns with %j exactly as clicking does',
    async (key) => {
      const clicked = await answersByClick();
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(
        <OrderingResponseInput
          question={question}
          savedAnswer={null}
          onChange={onChange}
        />
      );
      for (const name of steps) {
        await tabTo(user, name);
        await user.keyboard(key);
      }
      const typed = onChange.mock.calls.map((c) => c[0] as string);
      expect(typed).toEqual(expected);
      expect(typed).toEqual(clicked);
    }
  );

  it('keeps focus on the item and says where it went', async () => {
    const user = userEvent.setup();
    render(
      <OrderingResponseInput
        question={question}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await tabTo(user, bankAlpha);
    await user.keyboard('{Enter}');
    await tabTo(user, empty1);
    await user.keyboard('{Enter}');
    expect(
      screen.getByRole('button', { name: /^Alpha, position 1/ })
    ).toHaveFocus();
    expect(liveLine()).toBe('Alpha placed in position 1.');
    await user.click(
      screen.getByRole('button', { name: /Move position 1 down/ })
    );
    expect(liveLine()).toBe('Alpha placed in position 2.');
    await tabTo(user, /^Alpha, position 2/);
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: bankAlpha })).toHaveFocus();
    expect(liveLine()).toBe('Alpha returned to the word bank.');
    expect(document.body.textContent).not.toMatch(/__bank__|bank-\d|slot-/);
    expect(document.body.textContent).not.toMatch(/press the space bar/i);
  });
});

describe('OrderingResponseInput question change', () => {
  it('clears the spoken line for the next question', async () => {
    const user = userEvent.setup();
    const view = render(
      <OrderingResponseInput
        question={makeQuestion(['Alpha', 'Beta'])}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await user.click(
      screen.getAllByRole('button', { name: /in word bank/ })[0]
    );
    await user.click(screen.getAllByRole('button', { name: /drop zone/i })[0]);
    expect(liveLine()).toMatch(/placed in/);
    view.rerender(
      <OrderingResponseInput
        question={{ ...makeQuestion(['Gamma', 'Delta']), id: 'next' }}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    expect(liveLine()).toBe('');
  });
});
