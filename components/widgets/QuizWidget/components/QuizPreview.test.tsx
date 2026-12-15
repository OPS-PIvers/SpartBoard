import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { QuizData } from '@/types';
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
