import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

import { QuizEditorModal } from './QuizEditorModal';
import type { QuizData, Rubric } from '@/types';

vi.mock('@/context/useAuth', () => ({
  useAuth: vi.fn(() => ({
    user: { uid: 'uid-test', displayName: 'Test Teacher' },
    canAccessFeature: vi.fn(() => false),
    canAccessQuizMediaResponse: vi.fn(() => false),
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
      isDirty,
    }: {
      isOpen: boolean;
      contextPane: React.ReactNode;
      detailPane: React.ReactNode;
      isDirty: boolean;
    }) => {
      if (!isOpen) return null;
      return (
        <div data-testid="editor-workspace" data-is-dirty={String(isDirty)}>
          <div data-testid="context-pane">{contextPane}</div>
          <div data-testid="detail-pane">{detailPane}</div>
        </div>
      );
    }
  ),
}));

vi.mock('./QuizEditor', async () => {
  const actual =
    await vi.importActual<typeof import('./QuizEditor')>('./QuizEditor');
  return {
    ...actual,
    QuizAiOverlay: () => null,
  };
});

const fakeQuiz: QuizData = {
  id: 'quiz-1',
  title: 'Science Review',
  questions: [
    {
      id: 'q1',
      text: 'What is photosynthesis?',
      type: 'MC',
      correctAnswer: 'A',
      incorrectAnswers: ['B', 'C', 'D'],
      timeLimit: 30,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const RUBRIC: Rubric = {
  id: 'rub-1',
  title: 'Paragraph Rubric',
  criteria: [
    {
      id: 'c1',
      name: 'Thesis',
      levels: [
        { id: 'l1', label: 'Below', points: 1 },
        { id: 'l2', label: 'Meets', points: 3 },
      ],
    },
    {
      id: 'c2',
      name: 'Evidence',
      levels: [
        { id: 'l3', label: 'Below', points: 1 },
        { id: 'l4', label: 'Meets', points: 4 },
      ],
    },
  ],
  createdAt: 1,
  updatedAt: 2,
};

const rubricQuiz: QuizData = {
  id: 'quiz-2',
  title: 'Writing',
  questions: [
    {
      id: 'q1',
      text: 'Explain your reasoning.',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 60,
      points: 7,
      rubricId: 'rub-1',
      rubricSnapshot: RUBRIC,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const wordLimitQuiz: QuizData = {
  id: 'quiz-3',
  title: 'Reflection',
  questions: [
    {
      id: 'q1',
      text: 'Reflect on the reading.',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 0,
      maxWords: 200,
    },
  ],
  createdAt: 1000,
  updatedAt: 2000,
};

const dirtyAttr = () =>
  screen.getByTestId('editor-workspace').getAttribute('data-is-dirty');

describe('QuizEditorModal isDirty', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('flips dirty when a rubric edit leaves the question points unchanged', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={rubricQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(dirtyAttr()).toBe('false');

    const detail = () => within(screen.getByTestId('detail-pane'));
    fireEvent.click(detail().getByRole('button', { name: 'Edit' }));

    fireEvent.change(screen.getByLabelText('Category 1 name'), {
      target: { value: 'Thesis Statement' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Attach to question' }));

    expect(
      detail().getByRole<HTMLInputElement>('spinbutton', { name: 'Points' })
        .valueAsNumber
    ).toBe(7);
    expect(dirtyAttr()).toBe('true');
  });

  it('flips dirty when a free-response minimum word count is set', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={wordLimitQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(dirtyAttr()).toBe('false');

    const detail = () => within(screen.getByTestId('detail-pane'));
    fireEvent.change(detail().getByLabelText('Minimum words'), {
      target: { value: '50' },
    });
    expect(dirtyAttr()).toBe('true');

    fireEvent.change(detail().getByLabelText('Minimum words'), {
      target: { value: '' },
    });
    expect(dirtyAttr()).toBe('false');
  });

  it('flips dirty when "Enforce limit" is toggled on a free-response question', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={wordLimitQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(dirtyAttr()).toBe('false');

    const detail = () => within(screen.getByTestId('detail-pane'));
    const enforceToggle = detail().getByRole('switch', {
      name: 'Enforce limit',
    });
    fireEvent.click(enforceToggle);
    expect(dirtyAttr()).toBe('true');

    fireEvent.click(enforceToggle);
    expect(dirtyAttr()).toBe('false');
  });

  it('shows the printed number in the list and edits it in the question form', () => {
    const labelled: QuizData = {
      ...fakeQuiz,
      questions: [{ ...fakeQuiz.questions[0], sourceLabel: '2·3' }],
    };
    render(
      <QuizEditorModal
        isOpen
        quiz={labelled}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    const context = within(screen.getByTestId('context-pane'));
    expect(context.getByText('2·3')).toBeTruthy();

    const field = within(screen.getByTestId('detail-pane')).getByLabelText(
      'Printed number'
    );
    expect((field as HTMLInputElement).value).toBe('2·3');

    fireEvent.change(field, { target: { value: '' } });
    expect(dirtyAttr()).toBe('true');
    expect(context.queryByText('2·3')).toBeNull();
    expect(context.getByText('1')).toBeTruthy();

    fireEvent.change(field, { target: { value: '2·3' } });
    expect(dirtyAttr()).toBe('false');
  });

  it('shows no printed-number field on a question no import labelled', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={fakeQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(
      within(screen.getByTestId('detail-pane')).queryByLabelText(
        'Printed number'
      )
    ).toBeNull();
  });

  const partsQuiz: QuizData = {
    ...fakeQuiz,
    questions: [
      { ...fakeQuiz.questions[0], id: 'a', partGroup: 'g' },
      {
        ...fakeQuiz.questions[0],
        id: 'b',
        text: 'Which detail supports it?',
        partGroup: 'g',
        needsPartA: true,
      },
    ],
  };

  it('keeps a linked question editable with the flag off, and notices the gate change', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={partsQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    fireEvent.click(
      within(screen.getByTestId('context-pane')).getByText(
        'Which detail supports it?'
      )
    );
    expect(dirtyAttr()).toBe('false');
    fireEvent.click(
      screen.getByLabelText(
        'Part A must be correct in order to earn credit for Part B.'
      )
    );
    expect(dirtyAttr()).toBe('true');
  });

  it('offers no parts on a plain question with the flag off', () => {
    render(
      <QuizEditorModal
        isOpen
        quiz={fakeQuiz}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: /Add Part/ })).toBeNull();
  });
});
