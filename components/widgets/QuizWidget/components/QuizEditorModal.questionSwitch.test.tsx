import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@/i18n';

import { QuizEditorModal } from './QuizEditorModal';
import type { QuizData } from '@/types';

const features = new Set<string>();

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { uid: 'uid-test', displayName: 'Test Teacher' },
    canAccessFeature: (id: string) => features.has(id),
    canAccessQuizMediaResponse: () => false,
  })),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: vi.fn(() => ({
    showAlert: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(false),
    showPrompt: vi.fn(),
  })),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: vi.fn(() => ({ driveService: null, userDomain: undefined })),
}));
vi.mock('@/hooks/useRubrics', () => ({
  useRubrics: () => ({
    rubrics: [],
    loading: false,
    error: null,
    saveRubric: vi.fn().mockResolvedValue(undefined),
    deleteRubric: vi.fn(),
    shareRubric: vi.fn(),
    importSharedRubric: vi.fn(),
  }),
}));
vi.mock('@/components/common/EditorWorkspace', () => ({
  EditorWorkspace: vi.fn(
    ({
      isOpen,
      contextPane,
      detailPane,
    }: {
      isOpen: boolean;
      contextPane: React.ReactNode;
      detailPane: React.ReactNode;
    }) =>
      isOpen ? (
        <>
          <div data-testid="context-pane">{contextPane}</div>
          <div data-testid="detail-pane">{detailPane}</div>
        </>
      ) : null
  ),
}));
vi.mock('./QuizEditor', async () => {
  const actual =
    await vi.importActual<typeof import('./QuizEditor')>('./QuizEditor');
  return { ...actual, QuizAiOverlay: () => null };
});

const quiz: QuizData = {
  id: 'quiz-keys',
  title: 'Unit 4',
  questions: [
    {
      id: 'q-order',
      text: 'Put the steps in order.',
      type: 'Ordering',
      correctAnswer: 'One|Two|Three',
      incorrectAnswers: [],
      timeLimit: 0,
    },
    {
      id: 'q-match',
      text: 'Match each term.',
      type: 'Matching',
      correctAnswer: 'A:1|B:2',
      incorrectAnswers: [],
      timeLimit: 0,
    },
    {
      id: 'q-free',
      text: 'Explain your plan.',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 0,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

beforeEach(() => {
  features.clear();
});

describe('Quiz editor question switching', () => {
  it('shows one prompt box after clicking through Ordering and Matching questions', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    const list = within(screen.getByTestId('context-pane'));
    const detail = () => within(screen.getByTestId('detail-pane'));
    for (const text of [
      'Put the steps in order.',
      'Match each term.',
      'Explain your plan.',
      'Match each term.',
      'Put the steps in order.',
      'Explain your plan.',
    ]) {
      fireEvent.click(list.getByText(text));
      expect(detail().getAllByText(/^question prompt$/i)).toHaveLength(1);
    }
  });

  it('selects a question from the keyboard', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    const list = within(screen.getByTestId('context-pane'));
    for (const [text, key] of [
      ['Match each term.', 'Enter'],
      ['Explain your plan.', ' '],
    ]) {
      const row = list.getByRole('button', { name: text });
      expect(row).toHaveAttribute('tabindex', '0');
      expect(row).not.toHaveAttribute('aria-current');
      fireEvent.keyDown(row, { key });
      expect(list.getByRole('button', { name: text })).toHaveAttribute(
        'aria-current',
        'true'
      );
    }
  });

  it('shows each delete button when it has keyboard focus', () => {
    render(
      <QuizEditorModal isOpen quiz={quiz} onClose={vi.fn()} onSave={vi.fn()} />
    );
    const buttons = within(screen.getByTestId('context-pane')).getAllByRole(
      'button',
      { name: 'Delete question' }
    );
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons)
      expect(button).toHaveClass('focus-visible:opacity-100');
  });
});
