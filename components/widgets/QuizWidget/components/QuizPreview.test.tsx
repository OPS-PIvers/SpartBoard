import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { QuizData, QuizQuestion } from '@/types';
import { QuizPreview } from './QuizPreview';

const QUIZ = {
  id: 'quiz-1',
  title: 'Cells',
  questions: [
    {
      id: 'q1',
      type: 'free-response',
      text: 'Why do muscle cells need more mitochondria?',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      stimulusIds: ['s1'],
    },
  ],
  stimuli: [
    {
      id: 's1',
      type: 'text',
      url: '',
      label: 'Reading',
      text: 'Muscle cells hold thousands of mitochondria.',
    },
  ],
  createdAt: 0,
  updatedAt: 0,
} as QuizData;

const stimulusHost = () =>
  screen
    .getByText('Muscle cells hold thousands of mitochondria.')
    .closest('[data-stimulus-id="s1"]');

describe('QuizPreview passage tools', () => {
  it('gives written-response stimuli the student highlight and guide bar tools', () => {
    render(<QuizPreview quiz={QUIZ} passageToolsOn />);
    expect(stimulusHost()).toHaveAttribute('data-stimulus-quotable', 'true');
    expect(stimulusHost()).toHaveAttribute('data-no-drag', 'true');
    expect(screen.getByRole('button', { name: /guide bar/i })).toBeVisible();
  });

  it('keeps the graded-manually note without the flag', () => {
    render(<QuizPreview quiz={QUIZ} />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(
      screen.getByText('Open-ended answer, graded manually.')
    ).toBeVisible();
  });

  it('gives written-response questions the student answer box', async () => {
    render(<QuizPreview quiz={QUIZ} stimulusQuotesOn />);
    expect(await screen.findByRole('textbox')).toHaveAttribute(
      'contenteditable',
      'true'
    );
    expect(
      screen.queryByText('Open-ended answer, graded manually.')
    ).toBeNull();
  });

  it('shows no guide bar without the flag', () => {
    render(<QuizPreview quiz={QUIZ} />);
    expect(screen.queryByRole('button', { name: /guide bar/i })).toBeNull();
  });
});

const question = (
  id: string,
  over: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  type: 'FIB',
  text: `Question ${id} ___`,
  timeLimit: 0,
  correctAnswer: 'x',
  incorrectAnswers: [],
  ...over,
});

const quizOf = (...questions: QuizQuestion[]): QuizData => ({
  id: 'quiz-2',
  title: 'Cells',
  questions,
  createdAt: 0,
  updatedAt: 0,
});

const next = () =>
  fireEvent.click(screen.getByRole('button', { name: /next/i }));
const reset = () => fireEvent.click(screen.getByTitle('Reset question'));
const blank = () => screen.getByPlaceholderText('Type the answer here...');

describe('QuizPreview countdown', () => {
  it('counts down on the first question as soon as the preview opens', () => {
    render(<QuizPreview quiz={quizOf(question('q1', { timeLimit: 45 }))} />);
    expect(screen.getByText('45s')).toBeVisible();
  });
});

describe('QuizPreview answer boxes', () => {
  it('empties the blank on the next question', () => {
    render(<QuizPreview quiz={quizOf(question('q1'), question('q2'))} />);
    fireEvent.change(blank(), { target: { value: 'first' } });
    next();
    expect(blank()).toHaveValue('');
  });

  it('empties the blank on Reset', () => {
    render(<QuizPreview quiz={quizOf(question('q1'))} />);
    fireEvent.change(blank(), { target: { value: 'typed' } });
    reset();
    expect(blank()).toHaveValue('');
  });
});

describe('QuizPreview Reset on other answer types', () => {
  it('drops the selection limit notice on Reset', () => {
    render(
      <QuizPreview
        quiz={quizOf(
          question('q1', {
            type: 'MA',
            correctAnswer: 'Red|Blue',
            incorrectAnswers: ['Green'],
            selectCount: 2,
          })
        )}
      />
    );
    for (const name of ['Red', 'Blue', 'Green'])
      fireEvent.click(screen.getByRole('checkbox', { name }));
    expect(screen.getByText(/You already selected 2/)).toBeVisible();
    reset();
    expect(screen.queryByText(/You already selected 2/)).toBeNull();
  });

  it('empties sorted cards on Reset', () => {
    render(
      <QuizPreview
        quiz={quizOf(
          question('q1', {
            type: 'Categorize',
            text: 'Sort',
            categories: ['Literal', 'Figurative'],
            correctAnswer: 'The dog ran.:Literal',
          })
        )}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /^The dog ran/ }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Put card in Literal' })
    );
    expect(
      screen.getByRole('button', { name: 'The dog ran., in Literal' })
    ).toBeVisible();
    reset();
    expect(
      screen.queryByRole('button', { name: 'The dog ran., in Literal' })
    ).toBeNull();
  });
});

describe('QuizPreview Reset on a two-part question', () => {
  it('drops the Part A pick from the Part B reference', () => {
    const part = (id: string) =>
      question(id, {
        type: 'MC',
        text: `Question ${id}`,
        correctAnswer: `${id} right`,
        incorrectAnswers: [`${id} wrong`],
        partGroup: 'g1',
      });
    render(<QuizPreview quiz={quizOf(part('a'), part('b'))} />);
    fireEvent.click(screen.getByRole('button', { name: 'a wrong' }));
    reset();
    next();
    expect(screen.getByTestId('part-a-reference')).not.toHaveTextContent(
      'a wrong'
    );
  });
});
