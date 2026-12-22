import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { CategorizeResponseInput } from '@/components/quiz/CategorizeResponseInput';
import type { QuizPublicQuestion } from '@/types';

const question: QuizPublicQuestion = {
  id: 'q1',
  type: 'Categorize',
  text: 'Sort',
  timeLimit: 0,
  categories: ['Literal', 'Figurative'],
  categoryCards: ['The dog ran.', 'The room was a zoo.', 'under the tree'],
};

const card = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^${name}`) });
const column = (name: string) =>
  screen.getByRole('button', { name: `Put card in ${name}` });

describe('CategorizeResponseInput', () => {
  it('places cards by tap and reports only placed cards', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <CategorizeResponseInput
        question={question}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    await user.click(card('The dog ran'));
    await user.click(column('Literal'));
    expect(onChange).toHaveBeenLastCalledWith('The dog ran.:Literal');
    await user.click(card('The room'));
    await user.click(column('Figurative'));
    expect(onChange).toHaveBeenLastCalledWith(
      'The dog ran.:Literal|The room was a zoo.:Figurative'
    );
    expect(card('The dog ran')).toHaveAccessibleName(
      'The dog ran., in Literal'
    );
  });

  it('places a card with the keyboard', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <CategorizeResponseInput
        question={question}
        savedAnswer={null}
        onChange={onChange}
      />
    );
    card('The dog ran').focus();
    await user.keyboard('{Enter}');
    column('Figurative').focus();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('The dog ran.:Figurative');
  });

  it('restores a saved answer, returns a card, and undoes a reset', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <CategorizeResponseInput
        question={question}
        savedAnswer="The dog ran.:Literal|The room was a zoo.:Figurative"
        onChange={onChange}
      />
    );
    expect(card('The dog ran')).toHaveAccessibleName(
      'The dog ran., in Literal'
    );
    await user.click(card('The dog ran'));
    await user.click(card('The dog ran'));
    expect(onChange).toHaveBeenLastCalledWith('The room was a zoo.:Figurative');
    await user.click(screen.getByRole('button', { name: /reset/i }));
    expect(onChange).toHaveBeenLastCalledWith('');
    await user.click(screen.getByRole('button', { name: /undo/i }));
    expect(onChange).toHaveBeenLastCalledWith('The room was a zoo.:Figurative');
  });
});
