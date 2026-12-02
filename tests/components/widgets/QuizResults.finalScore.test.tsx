import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import type { QuizConfig, QuizData, QuizResponse, QuizSession } from '@/types';
import type { FinalScoreOverlay } from '@/utils/gradebook/finalScoreOverlay';
import type { AttemptPolicy } from '@/utils/gradebook/gradebookCore';

// Hook stubs mirror QuizResults.pushGrades.test.tsx.
const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: [] },
    updateWidget: vi.fn(),
    addWidget: vi.fn(),
    addToast,
    rosters: [],
  }),
}));
// The overlay is the column listener's view; each test sets the saved Final score.
const overlay: { current: FinalScoreOverlay | null } = { current: null };
vi.mock('@/hooks/gradebook/useFinalScoreOverlay', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/hooks/gradebook/useFinalScoreOverlay')
  >()),
  useFinalScoreOverlay: () => overlay.current,
}));
const saveAttemptPolicy = vi.fn();
vi.mock(
  '@/hooks/gradebook/useGradebookColumnWrites',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('@/hooks/gradebook/useGradebookColumnWrites')
    >()),
    saveAttemptPolicy: (...args: unknown[]): Promise<void> =>
      saveAttemptPolicy(...args) as Promise<void>,
  })
);
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessQuizMediaResponse: () => false,
    refreshGoogleToken: () => Promise.resolve(null),
    googleAccessToken: null,
    user: { uid: 'teacher-1', email: 'teacher@orono.k12.mn.us' },
    orgId: null,
    // The grade-push button is additionally gated on the admin-managed
    // `google-classroom` feature doc; default-allow in this suite.
    canAccessFeature: (id: string) => id !== 'gradebook',
  }),
}));
// Auto-confirm the "Push grades?" dialog so the handler proceeds.
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn().mockResolvedValue(true) }),
}));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    plcs: [],
    clearPlcSharedSheetUrl: vi.fn(),
    setPlcSharedSheetUrl: vi.fn(),
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    byStudentUid: new Map(),
    byAssignmentPseudonym: new Map(),
  }),
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useClickOutside', () => ({ useClickOutside: vi.fn() }));
vi.mock('@/utils/quizDriveService', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/quizDriveService')>();
  class MockQuizDriveService {
    exportResultsToSheet = vi.fn();
    createPlcSheetAndShare = vi.fn();
    regeneratePlcSheet = vi.fn();
  }
  return { ...actual, QuizDriveService: MockQuizDriveService };
});

import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Sample Quiz',
  questions: [
    {
      id: 'q1',
      type: 'MC',
      text: 'Q1',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      timeLimit: 30,
      points: 1,
    },
  ],
  createdAt: 1,
  updatedAt: 1,
};

// The latest attempt missed the one question; an earlier attempt got it right.
const response = {
  studentUid: 'pseudo-A',
  pin: '1111',
  answers: [{ questionId: 'q1', answer: 'b', timestamp: 100 }],
  status: 'completed',
  submittedAt: 200,
  tabSwitchWarnings: 0,
} as unknown as QuizResponse;

const session = (attemptLimit: number | null) =>
  ({
    id: 'session-1',
    quizId: 'quiz-1',
    teacherUid: 'teacher-1',
    classIds: [],
    status: 'ended',
    attemptLimit,
  }) as unknown as QuizSession;

const makeOverlay = (attemptPolicy: AttemptPolicy): FinalScoreOverlay => ({
  kind: 'quiz',
  sessionId: 'session-1',
  ownerUid: 'teacher-1',
  marks: new Map(),
  column: {
    kind: 'quiz',
    sessionId: 'session-1',
    ownerUid: 'teacher-1',
    editorUids: [],
    category: null,
    countsTowardOverall: true,
    maxPointsOverride: null,
    attemptPolicy,
    targets: [],
    hiddenInRosterIds: [],
    updatedAt: 0,
  },
  flagDefs: [],
  autoFlags: false,
  dueAt: null,
  closeAt: null,
  attempts: new Map([
    [
      'pseudo-A',
      [
        { at: 100, points: 1, max: 1, state: 'scored' as const },
        { at: 200, points: 0, max: 1, state: 'scored' as const },
      ],
    ],
  ]),
});

const renderResults = (attemptLimit: number | null) =>
  render(
    <QuizResults
      quiz={quiz}
      responses={[response]}
      config={{ view: 'results' } as unknown as QuizConfig}
      onBack={vi.fn()}
      session={session(attemptLimit)}
    />
  );

const classAverage = () =>
  screen.getByText(/class average/i).parentElement?.textContent ?? '';

describe('QuizResults Final score on a closed quiz', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    saveAttemptPolicy.mockResolvedValue(undefined);
  });

  it('shows the saved choice and averages the latest attempt', () => {
    overlay.current = makeOverlay('latest');
    renderResults(3);
    const group = screen.getByRole('group', { name: 'Final score' });
    expect(
      within(group).getByRole('button', { name: 'Latest' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(classAverage()).toContain('0%');
  });

  it("averages each student's highest attempt when Highest is saved", () => {
    overlay.current = makeOverlay('highest');
    renderResults(3);
    expect(classAverage()).toContain('100%');
  });

  it("shows each student's Final score points on the Students screen", () => {
    overlay.current = makeOverlay('highest');
    renderResults(3);
    fireEvent.click(screen.getByRole('button', { name: /^Students/ }));
    expect(screen.getByText('1/1 pts')).toBeInTheDocument();
    expect(screen.queryByText('0/1 pts')).toBeNull();
  });

  it('saves a new choice to the gradebook column', async () => {
    overlay.current = makeOverlay('latest');
    renderResults(null);
    fireEvent.click(screen.getByRole('button', { name: 'Average' }));
    await waitFor(() =>
      expect(saveAttemptPolicy).toHaveBeenCalledWith(
        'teacher-1',
        'session-1',
        'quiz',
        'average'
      )
    );
    expect(screen.getByRole('button', { name: 'Average' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('puts the saved choice back when the save fails', async () => {
    overlay.current = makeOverlay('latest');
    saveAttemptPolicy.mockRejectedValue(new Error('denied'));
    renderResults(3);
    fireEvent.click(screen.getByRole('button', { name: 'Highest' }));
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        "Couldn't save the final score. Try again.",
        'error'
      )
    );
    expect(screen.getByRole('button', { name: 'Latest' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('hides the row for a one-attempt quiz with no retakes', () => {
    overlay.current = { ...makeOverlay('latest'), attempts: new Map() };
    renderResults(1);
    expect(screen.queryByRole('group', { name: 'Final score' })).toBeNull();
  });

  it('hides the row when the viewer is not the owner', () => {
    overlay.current = null;
    renderResults(3);
    expect(screen.queryByRole('group', { name: 'Final score' })).toBeNull();
  });
});
