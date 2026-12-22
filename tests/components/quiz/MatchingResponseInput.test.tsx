import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { MatchingResponseInput } from '@/components/quiz/MatchingResponseInput';
import type { QuizPublicQuestion } from '@/types';

function makeQuestion(
  matchingLeft: string[],
  matchingRight: string[]
): QuizPublicQuestion {
  return {
    id: 'q1',
    type: 'Matching',
    text: 'Match the items',
    timeLimit: 0,
    matchingLeft,
    matchingRight,
  };
}

describe('MatchingResponseInput pictures', () => {
  it('shows each picture beside its own term and match', () => {
    render(
      <MatchingResponseInput
        question={{
          ...makeQuestion(['Dog', 'Frog'], ['Mammal', 'Amphibian', 'Reptile']),
          matchingLeftImages: ['', 'https://img/frog'],
          matchingRightImages: ['', '', 'https://img/reptile'],
        }}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    expect(
      document.querySelector('img[src="https://img/frog"]')?.closest('span')
        ?.textContent
    ).toContain('Frog');
    expect(
      document
        .querySelector('img[src="https://img/reptile"]')
        ?.closest('button')?.textContent
    ).toBe('Reptile');
    expect(document.querySelectorAll('img')).toHaveLength(2);
  });

  it('ignores a picture list that no longer lines up', () => {
    render(
      <MatchingResponseInput
        question={{
          ...makeQuestion(['Dog'], ['Mammal', 'Reptile']),
          matchingRightImages: ['https://img/only-one'],
        }}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    expect(document.querySelectorAll('img')).toHaveLength(0);
  });

  it('stacks a term picture above its text on phones', () => {
    render(
      <MatchingResponseInput
        question={{
          ...makeQuestion(['Check for Task Understanding'], ['Mammal']),
          matchingLeftImages: ['https://img/task'],
        }}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const wrapper = document
      .querySelector('img[src="https://img/task"]')
      ?.closest('[data-testid="matching-term"]');
    expect(wrapper).toHaveTextContent('Check for Task Understanding');
    expect(wrapper?.className).toContain('flex-col');
    expect(wrapper?.className).toContain('sm:flex-row');
  });
});

describe('MatchingResponseInput', () => {
  it('renders all definitions from matchingRight as selectable bank chips', () => {
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={makeQuestion(
          ['France', 'Germany'],
          ['Paris', 'Berlin', 'quack', 'oink']
        )}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    expect(screen.getByRole('button', { name: /Paris/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Berlin/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /quack/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /oink/ })).toBeInTheDocument();
  });

  it('serializes term:def pairs in matchingLeft order on tap-to-place', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={makeQuestion(['France', 'Germany'], ['Paris', 'Berlin'])}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    await user.click(
      screen.getByRole('button', { name: /Paris, in word bank/ })
    );
    await user.click(
      screen.getByRole('button', { name: /Drop zone for France/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('France:Paris|Germany:');

    await user.click(
      screen.getByRole('button', { name: /Berlin, in word bank/ })
    );
    await user.click(
      screen.getByRole('button', { name: /Drop zone for Germany/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('France:Paris|Germany:Berlin');
  });

  it('hydrates from a saved answer so placed chips render in their zones', () => {
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={makeQuestion(['France', 'Germany'], ['Paris', 'Berlin'])}
        savedAnswer="France:Paris|Germany:Berlin"
        onChange={onChange}
      />
    );
    expect(
      screen.getByRole('button', { name: /Paris, matched to France/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Berlin, matched to Germany/ })
    ).toBeInTheDocument();
  });

  it('reset returns every placed chip to the bank and emits empty pairs', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={makeQuestion(['France', 'Germany'], ['Paris', 'Berlin'])}
        savedAnswer="France:Paris|Germany:Berlin"
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(onChange).toHaveBeenLastCalledWith('France:|Germany:');
    expect(
      screen.getByRole('button', { name: /Drop zone for France/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Drop zone for Germany/ })
    ).toBeInTheDocument();
  });

  it('preserves a colon inside a definition through the place + serialize round-trip', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={makeQuestion(['breakfast'], ['9:00 AM'])}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    await user.click(
      screen.getByRole('button', { name: /9:00 AM, in word bank/ })
    );
    await user.click(
      screen.getByRole('button', { name: /Drop zone for breakfast/ })
    );
    expect(onChange).toHaveBeenLastCalledWith('breakfast:9:00 AM');
  });
});

describe('MatchingResponseInput undo reset', () => {
  const q = () => makeQuestion(['France', 'Germany'], ['Paris', 'Berlin']);

  it('Undo brings the placements back and emits them', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MatchingResponseInput
        question={q()}
        savedAnswer="France:Paris|Germany:"
        onChange={onChange}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(onChange).toHaveBeenLastCalledWith('France:|Germany:');
    await user.click(screen.getByRole('button', { name: 'Undo reset' }));
    expect(onChange).toHaveBeenLastCalledWith('France:Paris|Germany:');
    expect(
      screen.getByRole('button', { name: /Paris, matched to France/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
  });

  it('a new placement after Reset removes Undo', async () => {
    const user = userEvent.setup();
    render(
      <MatchingResponseInput
        question={q()}
        savedAnswer="France:Paris|Germany:"
        onChange={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(
      screen.getByRole('button', { name: 'Undo reset' })
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /Paris, in word bank/ })
    );
    await user.click(
      screen.getByRole('button', { name: /Drop zone for France/ })
    );
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
  });

  it('Reset with nothing placed does not offer Undo', async () => {
    const user = userEvent.setup();
    render(
      <MatchingResponseInput
        question={q()}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: /Reset/ }));
    expect(
      screen.queryByRole('button', { name: 'Undo reset' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reset/ })).toBeInTheDocument();
  });
});

describe('MatchingResponseInput bank order', () => {
  const rights = ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'];
  const lefts = ['A', 'B'];
  const bankOrder = () =>
    screen
      .getAllByRole('button', { name: /in word bank/ })
      .map((b) => (b.getAttribute('aria-label') ?? '').split(',')[0]);

  it('keeps the same bank order on remount', () => {
    const view = render(
      <MatchingResponseInput
        question={makeQuestion(lefts, rights)}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const first = bankOrder();
    view.unmount();
    for (let i = 0; i < 3; i++) {
      const again = render(
        <MatchingResponseInput
          question={makeQuestion(lefts, rights)}
          savedAnswer={null}
          onChange={vi.fn()}
        />
      );
      expect(bankOrder()).toEqual(first);
      again.unmount();
    }
  });

  it('keeps the remaining bank order when saved matches are placed', () => {
    const view = render(
      <MatchingResponseInput
        question={makeQuestion(lefts, rights)}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const full = bankOrder();
    view.unmount();
    render(
      <MatchingResponseInput
        question={makeQuestion(lefts, rights)}
        savedAnswer="A:a1|B:b2"
        onChange={vi.fn()}
      />
    );
    expect(bankOrder()).toEqual(full.filter((x) => x !== 'a1' && x !== 'b2'));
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

describe('MatchingResponseInput keyboard', () => {
  const question = makeQuestion(['France', 'Germany'], ['Paris', 'Berlin']);
  const bankParis = /Paris, in word bank/;
  const bankBerlin = /Berlin, in word bank/;
  const emptyFrance = /Drop zone for France/;
  const emptyGermany = /Drop zone for Germany/;
  const steps = [
    bankParis,
    emptyFrance,
    /Paris, matched to France/,
    emptyGermany,
    /Paris, matched to Germany/,
    /Paris, matched to Germany/,
    bankBerlin,
    emptyFrance,
  ];
  const expected = [
    'France:Paris|Germany:',
    'France:|Germany:Paris',
    'France:|Germany:',
    'France:Berlin|Germany:',
  ];

  const answersByClick = async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const view = render(
      <MatchingResponseInput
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
        <MatchingResponseInput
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
      <MatchingResponseInput
        question={question}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await tabTo(user, bankParis);
    await user.keyboard('{Enter}');
    await tabTo(user, emptyFrance);
    await user.keyboard('{Enter}');
    const placed = screen.getByRole('button', {
      name: /Paris, matched to France/,
    });
    expect(placed).toHaveFocus();
    expect(liveLine()).toBe('Paris placed in France.');
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: bankParis })).toHaveFocus();
    expect(liveLine()).toBe('Paris returned to the word bank.');
    expect(document.body.textContent).not.toMatch(/__bank__|bank-\d|zone-/);
    expect(document.body.textContent).not.toMatch(/press the space bar/i);
  });

  it('ignores the repeats of a held Enter so a placed match stays put', () => {
    render(
      <MatchingResponseInput
        question={question}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    const chip = screen.getByRole('button', { name: bankParis });
    expect(fireEvent.keyDown(chip, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(chip, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('does not move focus for a mouse or touch placement', async () => {
    const user = userEvent.setup();
    render(
      <MatchingResponseInput
        question={question}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    await user.click(screen.getByRole('button', { name: bankParis }));
    await user.click(screen.getByRole('button', { name: emptyFrance }));
    expect(
      screen.getByRole('button', { name: /Paris, matched to France/ })
    ).not.toHaveFocus();
  });
});

describe('MatchingResponseInput question change', () => {
  it('clears the spoken line for the next question', async () => {
    const user = userEvent.setup();
    const view = render(
      <MatchingResponseInput
        question={makeQuestion(['France', 'Germany'], ['Paris', 'Berlin'])}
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
      <MatchingResponseInput
        question={{
          ...makeQuestion(['Spain', 'Italy'], ['Madrid', 'Rome']),
          id: 'next',
        }}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    expect(liveLine()).toBe('');
  });
});
