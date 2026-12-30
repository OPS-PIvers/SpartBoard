import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { FlashcardCard, FlashcardTestType } from '@/types';
import { TestMode, type TestModeCheck } from './TestMode';

const cards: FlashcardCard[] = Array.from({ length: 5 }, (_, index) => ({
  id: `c${index}`,
  term: `term ${index}`,
  definition: `def ${index}`,
}));

const renderMatching = (
  options: {
    deck?: FlashcardCard[];
    testTypes?: FlashcardTestType[];
    questionBar?: boolean;
    check?: TestModeCheck;
    onComplete?: () => void;
  } = {}
) =>
  render(
    <TestMode
      cards={options.deck ?? cards}
      round={1}
      showFirst="term"
      termLanguage="es-US"
      definitionLanguage="en-US"
      strict={false}
      testTypes={options.testTypes ?? ['matching']}
      testCount="all"
      dark={false}
      questionBar={options.questionBar}
      check={options.check}
      onRecordBatch={vi.fn()}
      onComplete={options.onComplete}
    />
  );

const termsGroup = () => screen.getByRole('group', { name: 'Term' });
const definitionsGroup = () =>
  screen.getByRole('group', { name: 'Definition' });

describe('TestMode matching', () => {
  beforeAll(() => {
    Element.prototype.scrollTo = vi.fn();
  });

  it('shows one block of every pair with answers that carry no card ids', () => {
    const { container } = renderMatching();
    expect(screen.getByText('1-5. Matching')).toBeTruthy();
    expect(within(termsGroup()).getAllByRole('button')).toHaveLength(5);
    const answers = within(definitionsGroup()).getAllByRole('button');
    expect(answers.map((button) => button.textContent).sort()).toEqual(
      cards.map((card) => card.definition)
    );
    for (const answer of answers) {
      expect(answer.outerHTML).not.toMatch(/c\d/);
    }
    expect(container.querySelectorAll('[data-test-index]')).toHaveLength(1);
  });

  it('pairs by keyboard, moves a used answer and grades each pair', async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    renderMatching({ onComplete });
    const pairByKeyboard = async (term: string, definition: string) => {
      within(termsGroup()).getByRole('button', { name: term }).focus();
      await user.keyboard('{Enter}');
      within(definitionsGroup())
        .getByRole('button', { name: new RegExp(`^${definition}`) })
        .focus();
      await user.keyboard('{Enter}');
    };
    await pairByKeyboard('term 0', 'def 1');
    await pairByKeyboard('term 1', 'def 1');
    expect(
      within(definitionsGroup()).getByRole('button', {
        name: 'def 1, matched with term 1',
      })
    ).toBeTruthy();
    expect(
      within(termsGroup()).getByRole('button', {
        name: 'term 1, matched with def 1',
      })
    ).toBeTruthy();
    expect(
      within(termsGroup()).getByRole('button', { name: 'term 0' })
    ).toBeTruthy();
    await pairByKeyboard('term 0', 'def 0');
    await pairByKeyboard('term 2', 'def 3');
    await pairByKeyboard('term 3', 'def 2');
    await pairByKeyboard('term 4', 'def 4');
    await user.click(screen.getByRole('button', { name: 'Submit test' }));
    expect(onComplete).toHaveBeenCalledWith({
      types: ['matching'],
      count: 5,
      score: 3,
    });
  });

  it('clears a selection with Escape and a pair with Remove match', async () => {
    const user = userEvent.setup();
    renderMatching();
    await user.click(
      within(termsGroup()).getByRole('button', { name: 'term 2' })
    );
    expect(
      within(termsGroup())
        .getByRole('button', { name: 'term 2' })
        .getAttribute('aria-pressed')
    ).toBe('true');
    await user.keyboard('{Escape}');
    expect(
      within(termsGroup())
        .getByRole('button', { name: 'term 2' })
        .getAttribute('aria-pressed')
    ).toBe('false');
    await user.click(
      within(definitionsGroup()).getByRole('button', { name: 'def 2' })
    );
    await user.click(
      within(termsGroup()).getByRole('button', { name: 'term 2' })
    );
    await user.click(screen.getByRole('button', { name: 'Remove match' }));
    expect(
      within(termsGroup()).getByRole('button', { name: 'term 2' })
    ).toBeTruthy();
  });

  it('sends each pair to the server as a matching answer in a Check', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    renderMatching({
      check: { submitting: false, onSubmit },
      questionBar: true,
    });
    for (const card of cards) {
      await user.click(
        within(termsGroup()).getByRole('button', { name: card.term })
      );
      await user.click(
        within(definitionsGroup()).getByRole('button', {
          name: card.definition,
        })
      );
    }
    await user.click(screen.getByRole('button', { name: 'Submit test' }));
    const sent = onSubmit.mock.calls[0]?.[0] as Array<{ cardId: string }>;
    expect([...sent].sort((a, b) => a.cardId.localeCompare(b.cardId))).toEqual(
      cards.map((card) => ({
        cardId: card.id,
        type: 'matching',
        response: card.definition,
      }))
    );
  });

  it('falls back to fill in the blank below four cards', () => {
    render(
      <TestMode
        cards={cards.slice(0, 3)}
        round={1}
        showFirst="term"
        termLanguage="es-US"
        definitionLanguage="en-US"
        strict={false}
        testTypes={['matching']}
        testCount="all"
        dark={false}
        onRecordBatch={vi.fn()}
      />
    );
    expect(screen.queryByRole('group', { name: 'Term' })).toBeNull();
    expect(screen.getAllByText(/Fill in the blank/)).toHaveLength(3);
  });

  it('steps over whole blocks in the question bar and moves focus into each', async () => {
    const user = userEvent.setup();
    const deck = Array.from({ length: 12 }, (_, index) => ({
      id: `d${index}`,
      term: `word ${index}`,
      definition: `meaning ${index}`,
    }));
    renderMatching({ deck, questionBar: true });
    expect(screen.getByText('Questions 1-6 of 12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next question' }));
    expect(screen.getByText('Questions 7-12 of 12')).toBeTruthy();
    expect(
      screen
        .getByRole<HTMLButtonElement>('button', { name: 'Next question' })
        .hasAttribute('disabled')
    ).toBe(true);
    const terms = within(termsGroup()).getAllByRole('button');
    expect(document.activeElement).toBe(terms[0]);
    await user.click(screen.getByRole('button', { name: 'Previous question' }));
    expect(screen.getByText('Questions 1-6 of 12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'All questions' }));
    await user.click(screen.getByRole('button', { name: 'Next unanswered' }));
    expect(screen.getByText('Questions 7-12 of 12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('Questions 1-6 of 12')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Questions 7-12 of 12')).toBeTruthy();
  });
});
