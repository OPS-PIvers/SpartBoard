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
  it('always says some cards might not be used', () => {
    render(
      <CategorizeResponseInput
        question={question}
        savedAnswer={null}
        onChange={vi.fn()}
      />
    );
    expect(screen.getByText('Some cards might not be used.')).toBeVisible();
  });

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

  it('places the picked up card when a card already in a column is tapped', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <CategorizeResponseInput
        question={question}
        savedAnswer="The dog ran.:Literal"
        onChange={onChange}
      />
    );
    await user.click(card('under the tree'));
    await user.click(card('The dog ran'));
    expect(onChange).toHaveBeenLastCalledWith(
      'The dog ran.:Literal|under the tree:Literal'
    );
    await user.click(card('The room'));
    await user.click(column('Figurative'));
    expect(onChange).toHaveBeenLastCalledWith(
      'The dog ran.:Literal|The room was a zoo.:Figurative|under the tree:Literal'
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

  const saved = 'The dog ran.:Literal|The room was a zoo.:Figurative';
  const view = (q: QuizPublicQuestion, onChange = vi.fn()) => (
    <CategorizeResponseInput
      question={q}
      savedAnswer={saved}
      onChange={onChange}
    />
  );

  it('keeps cards in their categories when a sync reorders them', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(view(question, onChange));
    rerender(
      view(
        {
          ...question,
          categoryCards: [...(question.categoryCards ?? [])].reverse(),
          categories: ['Figurative', 'Literal'],
        },
        onChange
      )
    );
    expect(card('The dog ran')).toHaveAccessibleName(
      'The dog ran., in Literal'
    );
    expect(card('The room')).toHaveAccessibleName(
      'The room was a zoo., in Figurative'
    );
    expect(card('under the tree')).toHaveAccessibleName(
      'under the tree, in card bank'
    );
    await user.click(card('under the tree'));
    await user.click(column('Literal'));
    const saved = onChange.mock.lastCall?.[0] as string;
    expect(saved.split('|').sort()).toEqual([
      'The dog ran.:Literal',
      'The room was a zoo.:Figurative',
      'under the tree:Literal',
    ]);
  });

  it('keeps places when the labels are translated', () => {
    const { rerender } = render(view(question));
    rerender(
      view({
        ...question,
        categories: ['Literal ES', 'Figurado'],
        categoryCards: ['El perro.', 'El zoo.', 'bajo el arbol'],
      })
    );
    expect(card('El perro')).toHaveAccessibleName('El perro., in Literal ES');
    expect(card('bajo')).toHaveAccessibleName('bajo el arbol, in card bank');
  });

  it('moves focus to the card sent back to Cards', async () => {
    const user = userEvent.setup();
    render(view(question));
    await user.click(card('The dog ran'));
    await user.click(
      screen.getByRole('button', { name: 'Move card back to Cards' })
    );
    expect(card('The dog ran')).toHaveFocus();
    expect(card('The dog ran')).toHaveAccessibleName(
      'The dog ran., in card bank'
    );
  });

  it('announces a picked up card by its name', async () => {
    const user = userEvent.setup();
    render(view(question));
    card('The dog ran').focus();
    await user.keyboard(' ');
    expect(
      await screen.findByText(/Picked up The dog ran/)
    ).toBeInTheDocument();
    expect(screen.queryByText(/draggable item/i)).toBeNull();
  });
});
