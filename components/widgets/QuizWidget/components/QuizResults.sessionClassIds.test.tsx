import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { QuizConfig, QuizData, QuizResponse, QuizSession } from '@/types';

const teacher = vi.hoisted((): { orgId: string | null; rosters: object[] } => ({
  orgId: null,
  rosters: [],
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: null,
    updateWidget: vi.fn(),
    addWidget: vi.fn(),
    addToast: vi.fn(),
    rosters: teacher.rosters,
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
    ensureGoogleScope: vi.fn(),
    user: { uid: 'teacher-1' },
    orgId: teacher.orgId,
    canAccessFeature: () => false,
    isExternalUser: false,
    googleAccessToken: null,
    refreshGoogleToken: vi.fn(),
    canAccessQuizMediaResponse: () => false,
    quizGraderMode: 'list',
    quizGraderAutoAdvance: false,
    updateAccountPreferences: vi.fn(),
  }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/hooks/usePlcs', () => ({
  usePlcs: () => ({
    plcs: [],
    clearPlcSharedSheetUrl: vi.fn(),
    setPlcSharedSheetUrl: vi.fn(),
  }),
}));
const pseudonymClassIds: (readonly string[])[] = [];
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: (
    _sessionId: string | null,
    classIds: readonly string[]
  ) => {
    pseudonymClassIds.push(classIds);
    return { byStudentUid: new Map(), loading: false };
  },
  formatStudentName: () => '',
}));
vi.mock('@/hooks/useLtiSessionNames', () => ({
  useLtiSessionNames: () => new Map(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { QuizResults } from './QuizResults';

const quiz = { id: 'q1', title: 'Cells', questions: [] } as unknown as QuizData;
const config = {} as QuizConfig;

const session = (over: Partial<QuizSession> = {}): QuizSession => ({
  id: 's1',
  assignmentId: 's1',
  quizId: 'q1',
  quizTitle: 'Cells',
  teacherUid: 'teacher-1',
  status: 'active',
  sessionMode: 'student',
  currentQuestionIndex: 0,
  startedAt: Date.UTC(2026, 8, 23, 14, 0, 0),
  endedAt: null,
  code: 'AB12CD',
  totalQuestions: 0,
  publicQuestions: [],
  ...over,
});

const results = (s: QuizSession, responses: QuizResponse[] = []) => (
  <QuizResults
    quiz={quiz}
    responses={responses}
    config={config}
    onBack={vi.fn()}
    session={s}
  />
);

describe('QuizResults — class ids for student names', () => {
  beforeEach(() => {
    pseudonymClassIds.length = 0;
    teacher.orgId = null;
    teacher.rosters = [];
  });

  it.each([
    ['orono', ['c1', 'c2']],
    ['lakeview', ['lakeview:c1', 'lakeview:c2']],
  ])('groups submissions by class name in %s', (orgId, classIds) => {
    teacher.orgId = orgId;
    teacher.rosters = [
      { id: 'r1', name: 'Period 1', classlinkClassId: 'c1', students: [] },
      { id: 'r2', name: 'Period 2', classlinkClassId: 'c2', students: [] },
    ];
    const responses = classIds.map((classId, i) => ({
      studentUid: `u${i}`,
      classId,
      joinedAt: 1,
      status: 'completed',
      answers: [],
      score: null,
      submittedAt: 2,
    })) as unknown as QuizResponse[];
    render(results(session({ classIds }), responses));
    expect(
      screen.getByRole('button', { name: /Period 1/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Period 2/ })
    ).toBeInTheDocument();
  });

  it('keeps the same class id list across session updates', () => {
    const classIds = ['c1', 'c2'];
    const { rerender } = render(results(session({ classIds })));
    rerender(results(session({ classIds, currentQuestionIndex: 1 })));

    expect(pseudonymClassIds[0]).toEqual(['c1', 'c2']);
    expect(new Set(pseudonymClassIds).size).toBe(1);
  });

  it('keeps one list for a single-class session across updates', () => {
    const { rerender } = render(results(session({ classId: 'c9' })));
    rerender(results(session({ classId: 'c9', currentQuestionIndex: 2 })));

    expect(pseudonymClassIds[0]).toEqual(['c9']);
    expect(new Set(pseudonymClassIds).size).toBe(1);
  });

  it('gives a new list when the targeted classes change', () => {
    const { rerender } = render(results(session({ classIds: ['c1'] })));
    rerender(results(session({ classIds: ['c1', 'c3'] })));

    expect(pseudonymClassIds.at(-1)).toEqual(['c1', 'c3']);
    expect(new Set(pseudonymClassIds).size).toBe(2);
  });
});
