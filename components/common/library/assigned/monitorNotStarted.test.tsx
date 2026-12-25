import { render, screen, within, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FlashcardAssignment,
  VideoActivityAssignment,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { VideoActivityLiveMonitor } from '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor';
import { FlashcardResultsView } from '@/components/widgets/Flashcards/results/FlashcardResultsView';

const h = vi.hoisted(() => {
  const student = (id: string, firstName: string) => ({
    id,
    firstName,
    lastName: 'Lee',
    pin: '',
    classLinkSourcedId: id,
  });
  return {
    session: undefined as object | undefined,
    results: [] as unknown[],
    rosters: [
      {
        id: 'r1',
        name: 'Period 1',
        classlinkClassId: 'c1',
        students: [student('a', 'Ana'), student('b', 'Ben')],
      },
      {
        id: 'r2',
        name: 'Period 2',
        classlinkClassId: 'c2',
        students: [student('c', 'Cal')],
      },
    ],
    names: new Map([
      ['ua', { givenName: 'Ana', familyName: 'Lee' }],
      ['ub', { givenName: 'Ben', familyName: 'Lee' }],
      ['uc', { givenName: 'Cal', familyName: 'Lee' }],
    ]),
  };
});

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', async (original) => ({
  ...(await original<object>()),
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(() => new Promise(() => undefined)),
  onSnapshot: vi.fn(() => vi.fn()),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters: h.rosters }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    orgId: null,
    featurePermissions: [],
    canAccessFeature: () => true,
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', async (original) => {
  const { resolveStudentTargetRef, studentTargetRefKey } =
    await vi.importActual<typeof import('@/utils/studentTargetRef')>(
      '@/utils/studentTargetRef'
    );
  const keys = new Map(
    h.rosters.flatMap((r) =>
      r.students.flatMap((s) => {
        const ref = resolveStudentTargetRef(s, r as never);
        return ref ? [[`u${s.id}`, studentTargetRefKey(ref)] as const] : [];
      })
    )
  );
  return {
    ...(await original<object>()),
    useAssignmentPseudonymsMulti: () => ({
      byStudentUid: h.names,
      targetRefKeyByStudentUid: keys,
      loading: false,
      error: null,
    }),
  };
});
vi.mock('@/hooks/useLtiSessionNames', () => ({
  useLtiSessionNames: () => new Map(),
}));
vi.mock('@/hooks/useFlashcardResults', () => ({
  useFlashcardResults: () => ({
    session: h.session,
    results: h.results,
    loading: false,
    error: null,
  }),
}));

const open = (rosterId: string, label: string) => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  rosterId,
});
const run = {
  id: 's1',
  sessionId: 's1',
  teacherUid: 't1',
  setTitle: 'Cells',
  activityTitle: 'Cells',
  status: 'active',
  rosterIds: ['r1', 'r2'],
  classIds: ['c1', 'c2'],
  periodNames: ['Period 1', 'Period 2'],
  classPeriodByClassId: { c1: 'Period 1', c2: 'Period 2' },
  periodAccess: { c1: open('r1', 'Period 1'), c2: open('r2', 'Period 2') },
};
const notStarted = () => screen.getByRole('button', { name: /Not started/ });
const pickClass = (value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Class' }), {
    target: { value },
  });

describe('Not started on a monitor', () => {
  beforeEach(() => {
    h.results = [];
  });

  it('counts and names the video activity students who have not opened it', () => {
    render(
      <VideoActivityLiveMonitor
        session={
          {
            ...run,
            assignmentName: 'Cells',
            questions: [],
            publicQuestions: [],
          } as unknown as VideoActivitySession
        }
        responses={[
          {
            studentUid: 'ua',
            classId: 'c1',
            answers: [],
            completedAt: 5,
          } as unknown as VideoActivityResponse,
        ]}
        onEnd={vi.fn()}
        makeUp={{
          run: run as unknown as VideoActivityAssignment,
          lifecycle: {} as never,
          onClosed: vi.fn(),
        }}
      />
    );
    expect(notStarted()).toHaveTextContent('1');
    fireEvent.click(notStarted());
    const list = screen.getByRole('group', { name: 'Students' });
    expect(within(list).getByText('Ben Lee')).toBeInTheDocument();
    expect(within(list).queryByText('Ana Lee')).toBeNull();
  });

  it('counts and names the flashcards students who have not opened it', () => {
    h.session = {
      ...run,
      kind: 'check',
      checkMode: 'write',
      termLanguage: 'es-ES',
      cards: [{ id: 'k1', term: 'uno', definition: 'one' }],
    };
    h.results = [{ studentUid: 'ua', classId: 'c1' }];
    render(
      <FlashcardResultsView
        assignment={run as unknown as FlashcardAssignment}
        onBack={vi.fn()}
      />
    );
    pickClass('');
    expect(notStarted()).toHaveTextContent('3');
    pickClass('c2');
    expect(notStarted()).toHaveTextContent('1');
    fireEvent.click(notStarted());
    expect(
      within(screen.getByRole('group', { name: 'Students' })).getByText(
        'Cal Lee'
      )
    ).toBeInTheDocument();
  });
});
