import type React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HubAssignedList } from '@/components/assignmentsHub/HubAssignedList';
import { VaAssignedFixture } from '@/components/widgets/VideoActivityWidget/components/vaAssignedFixture';
import { WritingAssignedFixture } from '@/components/widgets/Writing/components/writingAssignedFixture';
import type {
  UnifiedAssignmentRow,
  UnifiedAssignmentSources,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  buildAssignedInput,
  deriveAssignedStatus,
} from '@/utils/assignedStatus';

const writingDocs = vi.hoisted(() => ({ current: [] as object[] }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<object>()),
  collection: () => ({}),
  doc: () => ({}),
  onSnapshot: (_ref: unknown, next: (snap: unknown) => void) => {
    next({ docs: writingDocs.current.map((d) => ({ data: () => d })) });
    return () => undefined;
  },
}));

const NOW = 1_800_000_000_000;
const quiz = {
  id: 'q1',
  quizId: 'quiz-1',
  quizTitle: 'Fractions Quiz',
  teacherUid: 't1',
  status: 'inactive',
  createdAt: 1,
  closedAt: NOW - 1000,
};

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    featurePermissions: [],
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/hooks/useQuiz', () => ({
  useQuiz: () => ({ quizzes: [], loadQuizData: vi.fn() }),
}));
vi.mock('@/hooks/useQuizClassActions', () => ({
  useQuizClassActions: () => ({}),
}));
vi.mock(
  '@/components/widgets/QuizWidget/components/QuizAssignedTab',
  async (original) => ({
    ...(await original<object>()),
    useQuizAssignedRows: () => ({
      now: NOW,
      askCounts: vi.fn(),
      rows: [
        {
          id: 'q1',
          assignment: quiz,
          needsGrading: 3,
          bells: {},
          viewOnly: false,
          published: false,
          inProgress: false,
          responseCount: 3,
          picked: null,
          closes: null,
          status: deriveAssignedStatus(
            buildAssignedInput(
              quiz,
              {
                kind: 'quiz',
                title: quiz.quizTitle,
                viewOnly: false,
                publishesScores: true,
                scoresPublished: false,
              },
              {
                responses: Array.from({ length: 3 }, () => ({
                  started: true,
                  submitted: true,
                })),
                needsGrading: 3,
              }
            ),
            NOW
          ),
        },
      ],
    }),
  })
);

const none = { assignments: [] };
const sources = {
  quiz: { assignments: [quiz] },
  videoActivity: none,
  guidedLearning: none,
  miniApp: none,
  flashcards: none,
  writing: { records: [] },
  activityWall: none,
} as unknown as UnifiedAssignmentSources;

describe('HubAssignedList with work to grade', () => {
  it('offers Grade on a closed quiz where rows open the assignment page', () => {
    const onSelect = vi.fn();
    const list = (opensPages: boolean) => (
      <HubAssignedList
        rows={[{ id: 'q1', kind: 'quiz' } as UnifiedAssignmentRow]}
        sources={sources}
        loading={false}
        rosters={[]}
        selectedId={null}
        onSelect={onSelect}
        opensPages={opensPages}
        kindLabel={() => 'Quiz'}
      />
    );
    const { rerender } = render(list(false));
    expect(screen.queryByRole('button', { name: /^Grade/ })).toBeNull();
    rerender(list(true));
    fireEvent.click(screen.getByRole('button', { name: /^Grade/ }));
    expect(onSelect).toHaveBeenCalledWith('q1', true);
  });
  const closedRun = {
    teacherUid: 't1',
    createdAt: 1,
    closedAt: NOW - 1000,
    rosterIds: [],
  };
  const renderKind = (
    kind: 'video-activity' | 'writing',
    grading: 'points' | 'ungraded',
    onSelect = vi.fn()
  ) => {
    const response = (id: string, status: string) => ({
      studentUid: id,
      completedAt: 5,
      status,
      answers: [{ questionId: 'v1', answer: 'Because', answeredAt: 4 }],
    });
    writingDocs.current = [
      response('u1', 'turned-in'),
      response('u2', 'turned-in'),
      response('u3', 'returned'),
    ];
    render(
      <VaAssignedFixture.Provider
        value={
          {
            responses: { r1: [response('u1', ''), response('u2', '')] },
            questions: {
              r1: [
                {
                  id: 'v1',
                  type: 'SA',
                  text: 'Why?',
                  timestamp: 1,
                  correctAnswer: '',
                  incorrectAnswers: [],
                },
              ],
            },
          } as unknown as React.ContextType<typeof VaAssignedFixture>
        }
      >
        <WritingAssignedFixture.Provider
          value={
            {
              counts: {},
              grading: { r1: { grading: { mode: grading } } },
            } as unknown as React.ContextType<typeof WritingAssignedFixture>
          }
        >
          <HubAssignedList
            rows={[{ id: 'r1', kind } as UnifiedAssignmentRow]}
            sources={
              {
                ...sources,
                videoActivity: {
                  assignments:
                    kind === 'video-activity'
                      ? [
                          {
                            ...closedRun,
                            id: 'r1',
                            activityTitle: 'Cells',
                            status: 'inactive',
                          },
                        ]
                      : [],
                },
                writing: {
                  records:
                    kind === 'writing'
                      ? [
                          {
                            ...closedRun,
                            id: 'r1',
                            title: 'Essay',
                            status: 'ended',
                          },
                        ]
                      : [],
                },
              } as unknown as UnifiedAssignmentSources
            }
            loading={false}
            rosters={[]}
            selectedId={null}
            onSelect={onSelect}
            opensPages
            kindLabel={() => 'Kind'}
          />
        </WritingAssignedFixture.Provider>
      </VaAssignedFixture.Provider>
    );
    return onSelect;
  };

  it.each(['video-activity', 'writing'] as const)(
    'offers the same Grade button with its count on a closed %s',
    (kind) => {
      const onSelect = renderKind(kind, 'points');
      fireEvent.click(screen.getByRole('button', { name: 'Grade (2)' }));
      expect(onSelect).toHaveBeenCalledWith('r1', true);
    }
  );

  it('offers no Grade button on writing that is not graded', () => {
    renderKind('writing', 'ungraded');
    expect(screen.queryByRole('button', { name: /^Grade/ })).toBeNull();
  });
});
