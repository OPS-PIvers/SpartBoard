import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type {
  QuizConfig,
  QuizData,
  QuizResponse,
  QuizSession,
  Rubric,
} from '@/types';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: { widgets: [] },
    updateWidget: vi.fn(),
    addWidget: vi.fn(),
    addToast: vi.fn(),
    rosters: [],
  }),
}));
vi.mock('@/hooks/gradebook/useFinalScoreOverlay', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('@/hooks/gradebook/useFinalScoreOverlay')
  >()),
  useFinalScoreOverlay: () => null,
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessQuizMediaResponse: () => false,
    refreshGoogleToken: () => Promise.resolve(null),
    googleAccessToken: null,
    ensureGoogleScope: vi.fn(),
    user: { uid: 'teacher-1' },
    orgId: null,
    isExternalUser: false,
    canAccessFeature: () => false,
    updateAccountPreferences: vi.fn().mockResolvedValue(undefined),
  }),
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

const grader = vi.hoisted(() => ({
  save: undefined as ((rubric: Rubric) => Promise<void>) | undefined,
}));
vi.mock(
  '@/components/widgets/QuizWidget/components/FreeResponseGrader',
  () => ({
    FreeResponseGrader: (props: {
      onSaveRubric?: (rubric: Rubric) => Promise<void>;
    }) => {
      grader.save = props.onSaveRubric;
      return null;
    },
  })
);
const showConfirm = vi.hoisted(() => vi.fn());
vi.mock('@/context/useDialog', () => ({ useDialog: () => ({ showConfirm }) }));

import { QuizResults } from '@/components/widgets/QuizWidget/components/QuizResults';
import { RubricSaveCancelled } from '@/utils/rubricPoints';

const rubric = (top: number): Rubric => ({
  id: 'r1',
  title: 'Essay',
  createdAt: 0,
  updatedAt: 0,
  criteria: [
    {
      id: 'c1',
      name: 'Claim',
      levels: [{ id: 'l1', label: 'High', points: top }],
    },
  ],
});

const quiz: QuizData = {
  id: 'quiz-1',
  title: 'Essay quiz',
  createdAt: 1,
  updatedAt: 1,
  questions: [
    {
      id: 'w1',
      type: 'free-response',
      text: 'Explain why.',
      correctAnswer: '',
      incorrectAnswers: [],
      timeLimit: 0,
      points: 4,
      rubricSnapshot: rubric(4),
    },
  ],
};

const response = (key: string): QuizResponse =>
  ({
    studentUid: key,
    _responseKey: key,
    status: 'completed',
    submittedAt: 200,
    joinedAt: 1,
    tabSwitchWarnings: 0,
    answers: [{ questionId: 'w1', answer: 'Because.', answeredAt: 101 }],
    grading: {
      w1: { pointsAwarded: 2, pointsMax: 4, gradedBy: 't1', gradedAt: 1 },
    },
  }) as unknown as QuizResponse;

const session = {
  id: 'session-1',
  quizId: 'quiz-1',
  teacherUid: 'teacher-2',
  classIds: [],
} as unknown as QuizSession;

const setup = async (rubricPeerKeys: (rubric: Rubric) => Promise<string[]>) => {
  const onSaveRubric = vi.fn().mockResolvedValue(undefined);
  render(
    <QuizResults
      quiz={quiz}
      responses={[response('s1'), response('s2')]}
      config={{ view: 'results' } as unknown as QuizConfig}
      onBack={vi.fn()}
      session={session}
      tabWarningsEnabled
      openGraderOnEnter
      onSaveRubric={onSaveRubric}
      rubricPeerKeys={rubricPeerKeys}
    />
  );
  await waitFor(() => expect(grader.save).toBeDefined());
  return onSaveRubric;
};

describe('QuizResults rubric recalculation count', () => {
  beforeEach(() => {
    grader.save = undefined;
    showConfirm.mockReset();
    localStorage.clear();
  });

  it('counts students on other assignments once each', async () => {
    showConfirm.mockResolvedValue(false);
    const peers = vi.fn().mockResolvedValue(['s2', 's3', 's3']);
    const onSaveRubric = await setup(peers);
    await expect(grader.save?.(rubric(8))).rejects.toBeInstanceOf(
      RubricSaveCancelled
    );
    expect(peers).toHaveBeenCalledWith(rubric(8));
    expect(showConfirm).toHaveBeenCalledWith(
      expect.stringContaining('for 3 students'),
      expect.objectContaining({ title: 'Recalculate scores?' })
    );
    expect(onSaveRubric).not.toHaveBeenCalled();
  });

  it('saves nothing when the count could not finish', async () => {
    const onSaveRubric = await setup(() =>
      Promise.reject(new Error('stopped'))
    );
    await expect(grader.save?.(rubric(8))).rejects.toThrow('stopped');
    expect(showConfirm).not.toHaveBeenCalled();
    expect(onSaveRubric).not.toHaveBeenCalled();
  });
});
