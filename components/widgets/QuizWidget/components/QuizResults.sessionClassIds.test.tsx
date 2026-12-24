import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { QuizConfig, QuizData, QuizSession } from '@/types';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    activeDashboard: null,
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
    ensureGoogleScope: vi.fn(),
    user: { uid: 'teacher-1' },
    orgId: null,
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

const results = (s: QuizSession) => (
  <QuizResults
    quiz={quiz}
    responses={[]}
    config={config}
    onBack={vi.fn()}
    session={s}
  />
);

describe('QuizResults — class ids for student names', () => {
  beforeEach(() => {
    pseudonymClassIds.length = 0;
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
