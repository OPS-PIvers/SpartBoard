import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QuizEditorModal } from './QuizEditorModal';
import type { useQuizEditorState } from './useQuizEditorState';
import type { QuizData, QuizQuestion } from '@/types';

const captured = vi.hoisted((): { state: unknown } => ({ state: null }));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'uid-test' },
    canAccessFeature: () => false,
    canAccessQuizMediaResponse: () => false,
  }),
}));
vi.mock('@/components/common/EditorWorkspace', () => ({
  EditorWorkspace: ({
    isDirty,
    contextPane,
  }: {
    isDirty: boolean;
    contextPane: React.ReactNode;
  }) => (
    <div data-testid="workspace" data-dirty={String(isDirty)}>
      {contextPane}
    </div>
  ),
}));
vi.mock('./QuizEditor', () => ({
  QuizEditorContextPane: ({ state }: { state: unknown }) => {
    captured.state = state;
    return null;
  },
  QuizEditorDetailPane: () => null,
  QuizAiOverlay: () => null,
}));

const quiz: QuizData = {
  id: 'quiz',
  title: 'Quiz',
  questions: [
    {
      id: 'q1',
      text: 'What is a + b?',
      type: 'FIB',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 0,
      calc: {
        formula: 'a + b',
        variables: [{ name: 'a', min: 1, max: 9 }],
      } as unknown as QuizQuestion['calc'],
    },
  ],
  bankSlots: [
    { id: 's', bankId: 'b', bankTitle: 'Bank', mode: 'random', count: 2 },
  ],
  createdAt: 1,
  updatedAt: 1,
};

const state = () => captured.state as ReturnType<typeof useQuizEditorState>;
const dirty = () => screen.getByTestId('workspace').dataset.dirty;

describe('edits that count as unsaved changes', () => {
  beforeEach(() => {
    render(
      <QuizEditorModal
        isOpen
        quiz={quiz}
        autosave={false}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(dirty()).toBe('false');
  });

  it.each<[string, Partial<QuizQuestion>]>([
    [
      'a random number range',
      {
        calc: {
          formula: 'a + b',
          variables: [{ name: 'a', min: 1, max: 50 }],
        } as unknown as QuizQuestion['calc'],
      },
    ],
    ['the extra picks rule', { extraPickScoring: true }],
  ])('%s', (_name, patch) => {
    act(() => state().updateQuestion('q1', patch));
    expect(dirty()).toBe('true');
  });

  it('how bank questions are dealt', () => {
    act(() => state().updateBankSlot('s', { dealing: 'balanced' }));
    expect(dirty()).toBe('true');
  });
});
