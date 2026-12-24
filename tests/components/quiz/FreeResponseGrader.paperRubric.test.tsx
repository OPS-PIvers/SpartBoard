import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));

import { FreeResponseGrader } from '@/components/widgets/QuizWidget/components/FreeResponseGrader';
import { paperPrivateKey } from '@/utils/paperCropFetch';
import { AuthContext } from '@/context/AuthContextValue';
import type { AuthContextType } from '@/context/AuthContextValue';
import type {
  PaperPrivateAnswer,
  QuizData,
  QuizResponse,
  QuizResponseAnswer,
  WrittenAnswerGrade,
} from '@/types';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Quiz',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'mc',
      type: 'MC',
      text: 'Pick.',
      timeLimit: 0,
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
    },
    {
      id: 'q1',
      type: 'free-response',
      text: 'Explain.',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 4,
      rubricSnapshot: {
        id: 'r1',
        title: 'Essay',
        createdAt: 0,
        updatedAt: 0,
        criteria: [
          {
            id: 'c1',
            name: 'Claim',
            levels: [
              { id: 'c1a', label: 'Developing', points: 1 },
              { id: 'c1b', label: 'Strong', points: 2 },
            ],
          },
          {
            id: 'c2',
            name: 'Evidence',
            levels: [
              { id: 'c2a', label: 'Thin', points: 1 },
              { id: 'c2b', label: 'Solid', points: 2 },
            ],
          },
        ],
      },
    },
  ],
};

const paperAnswer = (
  over: Partial<QuizResponseAnswer>
): QuizResponseAnswer => ({
  questionId: 'q1',
  answer: '',
  answeredAt: 0,
  paperScanId: 'scan1',
  paperTranscript: 'pending',
  artifacts: [
    {
      id: 'hw_scan1_q1',
      slot: 'primary',
      kind: 'handwriting',
      storagePath: 'paper_written_crops/t1/scan1/1/q1.webp',
      uploadState: 'uploaded',
    },
  ],
  ...over,
});

const response = (key: string, answer: QuizResponseAnswer): QuizResponse => ({
  studentUid: key,
  _responseKey: key,
  answers: [answer],
  status: 'completed',
  joinedAt: 0,
  submittedAt: 0,
  score: 0,
  tabSwitchWarnings: 0,
  completedAttempts: 1,
});

const PAPER = {
  scanId: 'scan1',
  levels: [
    { criterionId: 'c1', levelId: 'c1b' },
    { criterionId: 'c2', levelId: 'c2a' },
  ],
};
const PAPER_SCORES = [
  { criterionId: 'c1', levelId: 'c1b', points: 2 },
  { criterionId: 'c2', levelId: 'c2a', points: 1 },
];

const graded = (
  points: number,
  rubricScores: WrittenAnswerGrade['rubricScores'],
  paperRubric?: typeof PAPER,
  paperScore?: { scanId: string; score: number }
) => ({
  ...response(
    'ada',
    paperAnswer({ paperTranscript: 'done', answer: '<p>Hi</p>' })
  ),
  grading: {
    q1: {
      pointsAwarded: points,
      rubricScores,
      gradedBy: 'teacher-1',
      gradedAt: 1,
      ...(paperRubric ? { paperRubric } : {}),
      ...(paperScore ? { paperScore } : {}),
    },
  },
});

const privateDoc: PaperPrivateAnswer = {
  scanId: 'scan1',
  status: 'done',
  attempts: 1,
  charged: false,
  updatedAt: 0,
};

const renderGrader = (
  r: QuizResponse,
  onSave = vi
    .fn<(k: string, q: string, g: WrittenAnswerGrade) => Promise<void>>()
    .mockResolvedValue(undefined)
) => {
  render(
    <AuthContext.Provider
      value={
        {
          canAccessFeature: () => true,
          canAccessQuizMediaResponse: () => false,
        } as unknown as AuthContextType
      }
    >
      <FreeResponseGrader
        quiz={quiz}
        responses={[r]}
        displayNameByResponseKey={new Map([['ada', 'Lovelace, Ada']])}
        teacherUid="teacher-1"
        sessionId="s1"
        paperPrivate={new Map([[paperPrivateKey('ada', 'q1'), privateDoc]])}
        resolvePaperCrop={vi
          .fn()
          .mockResolvedValue('data:image/webp;base64,AA')}
        onSaveGrade={onSave}
        onClose={vi.fn()}
      />
    </AuthContext.Provider>
  );
  return onSave;
};

const pickLevel = (label: string) =>
  fireEvent.click(
    screen.getAllByRole('button', { name: new RegExp(label) })[0]
  );

beforeEach(() => window.localStorage.clear());

describe('FreeResponseGrader paper rubrics', () => {
  it('shows nothing extra while the levels match the paper', () => {
    renderGrader(graded(3, PAPER_SCORES, PAPER));
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });

  it('picking another level is an override that keeps the paper rubric', async () => {
    const onSave = renderGrader(graded(3, PAPER_SCORES, PAPER));
    pickLevel('Solid');
    expect(screen.getByRole('button', { name: 'Clear override' })).toBeTruthy();
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    const grade = onSave.mock.calls[onSave.mock.calls.length - 1][2];
    expect(grade.rubricScores?.map((s) => s.levelId)).toEqual(['c1b', 'c2b']);
    expect(grade.pointsAwarded).toBe(4);
    expect(grade.paperRubric).toEqual(PAPER);
  });

  it('Clear override puts the paper levels and their total back', async () => {
    const onSave = renderGrader(
      graded(
        4,
        [
          { criterionId: 'c1', levelId: 'c1b', points: 2, note: 'Clear claim' },
          { criterionId: 'c2', levelId: 'c2b', points: 2 },
        ],
        PAPER
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear override' }));
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).value).toBe('3');
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
    expect(
      screen
        .getAllByRole('button', { name: /Thin/ })[0]
        .getAttribute('aria-pressed')
    ).toBe('true');
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    const grade = onSave.mock.calls[onSave.mock.calls.length - 1][2];
    expect(grade.pointsAwarded).toBe(3);
    expect(grade.rubricScores).toEqual([
      { ...PAPER_SCORES[0], note: 'Clear claim' },
      PAPER_SCORES[1],
    ]);
    expect(grade.paperRubric).toEqual(PAPER);
  });

  it('shows nothing for a rubric grade without a paper rubric', () => {
    renderGrader(
      graded(4, [
        PAPER_SCORES[0],
        { ...PAPER_SCORES[1], levelId: 'c2b', points: 2 },
      ])
    );
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });

  it('filling a category left blank on paper is not an override', () => {
    renderGrader(
      graded(2, [PAPER_SCORES[0]], {
        scanId: 'scan1',
        levels: [PAPER.levels[0]],
      })
    );
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
    pickLevel('Solid');
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });

  const oneBlank = () =>
    graded(2, [PAPER_SCORES[0]], {
      scanId: 'scan1',
      levels: [PAPER.levels[0]],
    });

  it('a category left blank on paper keeps the student ungraded', () => {
    renderGrader(oneBlank());
    expect(screen.getByText('0/1 graded')).toBeInTheDocument();
    expect(screen.queryByText('Graded')).toBeNull();
  });

  it('filling the blank category updates the score and marks it graded', async () => {
    const onSave = renderGrader(oneBlank());
    pickLevel('Solid');
    expect(screen.getByLabelText<HTMLInputElement>(/^Score$/).value).toBe('4');
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 3000 });
    expect(onSave.mock.calls[0][2].pointsAwarded).toBe(4);
  });

  it('counts a full rubric as graded', () => {
    renderGrader(graded(3, PAPER_SCORES, PAPER));
    expect(screen.getByText('1/1 graded')).toBeInTheDocument();
  });

  it('ignores paper levels the rubric no longer has', () => {
    renderGrader(
      graded(
        4,
        [PAPER_SCORES[0], { ...PAPER_SCORES[1], levelId: 'c2b', points: 2 }],
        {
          scanId: 'scan1',
          levels: [{ criterionId: 'c1', levelId: 'gone' }],
        }
      )
    );
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });

  it('an older paper score never keeps the icon on a rubric question', () => {
    renderGrader(graded(3, PAPER_SCORES, PAPER, { scanId: 'old', score: 1 }));
    expect(screen.queryByRole('button', { name: 'Clear override' })).toBeNull();
  });
});
