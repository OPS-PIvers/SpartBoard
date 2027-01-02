import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@/i18n';
import { QuizEditorModal } from '@/components/widgets/QuizWidget/components/QuizEditorModal';
import type { QuizData } from '@/types';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-test', displayName: 'Test Teacher' },
    canAccessFeature: (id: string) => id === 'quiz-teacher-scored-items',
    canAccessQuizMediaResponse: () => false,
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(false),
    showPrompt: vi.fn(),
  }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null, userDomain: undefined }),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({ rubrics: [], loading: false, error: null }),
}));

const quiz: QuizData = {
  id: 'quiz-phone',
  title: 'Unit 4',
  questions: [
    {
      id: 'q1',
      text: 'Match each term.',
      type: 'Matching',
      correctAnswer: 'A:1|B:2',
      incorrectAnswers: [],
      timeLimit: 0,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const back = () => screen.queryByRole('button', { name: 'Questions' });
const listColumn = () =>
  screen.getByRole('tablist').closest('.overflow-y-auto') as HTMLElement;

describe('Quiz editor on a phone', () => {
  it('swaps the list for the question and back again', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    expect(listColumn().className).not.toContain('max-sm:hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Match each term.' }));
    expect(listColumn().className).toContain('max-sm:hidden');
    fireEvent.click(back() as HTMLElement);
    expect(listColumn().className).not.toContain('max-sm:hidden');
  });

  it('opens a new teacher scored question', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'More ways to add' }));
    fireEvent.click(screen.getByText('Teacher scored question'));
    expect(listColumn().className).toContain('max-sm:hidden');
  });
});
