import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MiniAppSession, PeriodAccess } from '@/types';
import { SubmissionsModal } from './SubmissionsModal';

const { batchUpdate, batchCommit, submitted } = vi.hoisted(() => ({
  submitted: [] as string[],
  batchUpdate: vi.fn(),
  batchCommit: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/utils/serverTime', () => ({ getServerNow: () => 1_000 }));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
  getDocs: vi.fn(),
  onSnapshot: vi.fn((_q: unknown, next: (s: unknown) => void) => {
    next({
      docs: submitted.map((id) => ({
        id,
        data: () => ({ submittedAt: 1, attemptCount: 1 }),
      })),
    });
    return () => undefined;
  }),
  orderBy: vi.fn(),
  query: vi.fn(),
  runTransaction: vi.fn(
    async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
      await fn({
        get: () => Promise.resolve({ data: () => undefined }),
        update: batchUpdate,
      });
    }
  ),
  serverTimestamp: vi.fn(),
  Timestamp: { fromMillis: vi.fn() },
  updateDoc: vi.fn(() => Promise.resolve()),
  where: vi.fn(),
  writeBatch: vi.fn(() => ({ update: batchUpdate, commit: batchCommit })),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn(), rosters: [] }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1' },
    orgId: 'org',
    featurePermissions: [],
    canAccessFeature: () => false,
  }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: (_id: string, classIds: string[] | null) => ({
    byAssignmentPseudonym: new Map(
      classIds?.length === 1 && classIds[0] === 'cl-3' ? [['a3', {}]] : []
    ),
    loading: false,
    error: null,
  }),
  formatStudentName: () => '',
}));

const period = (over: Partial<PeriodAccess>): PeriodAccess => ({
  state: 'closed',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P',
  ...over,
});

const session = (over: Partial<MiniAppSession> = {}): MiniAppSession => ({
  id: 's1',
  appId: 'app-1',
  appTitle: 'Fractions',
  appHtml: '',
  teacherUid: 'teacher-1',
  assignmentName: 'Fractions',
  status: 'active',
  createdAt: 0,
  assignmentId: 'asg-1',
  appInContent: true,
  accessMode: 'assessment',
  resultsVersion: 2,
  periodAccess: {
    'cl-1': period({ label: 'P1' }),
    'cl-3': period({ label: 'P3', state: 'open' }),
  },
  ...over,
});

const renderModal = (s: MiniAppSession) =>
  render(
    <SubmissionsModal
      sessionId={s.id}
      assignmentName={s.assignmentName}
      session={s}
      onClose={vi.fn()}
    />
  );

beforeEach(() => {
  vi.clearAllMocks();
  submitted.length = 0;
});

describe('SubmissionsModal — per-period access', () => {
  it('numbers students it has no name for instead of showing their codes', () => {
    submitted.push('Xk3vQ9pLmN2');
    renderModal(session());
    fireEvent.click(screen.getByRole('button', { name: /1 student/ }));
    expect(screen.getByText('Student 1')).toBeInTheDocument();
    expect(screen.queryByText('Xk3vQ9pLmN2')).toBeNull();
  });

  it('shows a chip per period', () => {
    renderModal(session());
    expect(
      screen.getByRole('button', { name: /Start P1, now Closed/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Pause P3, now Live/ })
    ).toBeInTheDocument();
  });

  it('opens Students on the class it was given', () => {
    render(
      <SubmissionsModal
        sessionId="s1"
        assignmentName="Fractions"
        session={session()}
        view="monitor"
        initialClass="cl-3"
        onClose={vi.fn()}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Start P1, now Closed/ })
    ).toBeNull();
    expect(screen.getByLabelText('Class')).toHaveValue('cl-3');
  });

  it('starts a period on the session and on the archive row by its own id', async () => {
    renderModal(session());
    fireEvent.click(
      screen.getByRole('button', { name: /Start P1, now Closed/ })
    );
    await waitFor(() => expect(batchCommit).toHaveBeenCalledTimes(1));
    expect(batchUpdate.mock.calls.map((c) => c[0] as string)).toEqual([
      'mini_app_sessions/s1',
      'users/teacher-1/miniapp_assignments/asg-1',
    ]);
    expect(
      (batchUpdate.mock.calls[0][1] as { segments: string[] }).segments
    ).toEqual(['periodAccess', 'cl-1', 'state']);
  });

  it('pauses one live period', async () => {
    renderModal(session());
    fireEvent.click(screen.getByRole('button', { name: /Pause P3, now Live/ }));
    await waitFor(() => expect(batchUpdate).toHaveBeenCalledTimes(2));
    expect(batchUpdate.mock.calls[0]).toContain('paused');
  });

  it('shows no chips on a legacy or ended session', () => {
    const { unmount } = renderModal(
      session({ periodAccess: undefined, accessMode: undefined })
    );
    expect(screen.queryByRole('group', { name: 'Class periods' })).toBeNull();
    unmount();
    renderModal(session({ status: 'ended' }));
    expect(screen.queryByRole('group', { name: 'Class periods' })).toBeNull();
  });

  it('shows the Quiz-style monitor for older submissions', () => {
    const { unmount } = renderModal(session());
    expect(screen.getByRole('group', { name: 'Class periods' })).toBeVisible();
    unmount();
    renderModal(session({ resultsVersion: undefined }));
    expect(screen.getByRole('combobox', { name: 'Class' })).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Class periods' })).toBeNull();
  });

  it('opens Results on the class picked on the row', () => {
    submitted.push('a1', 'a3');
    const s = session({ status: 'ended' });
    render(
      <SubmissionsModal
        sessionId={s.id}
        assignmentName={s.assignmentName}
        session={s}
        onClose={vi.fn()}
        initialClass="cl-3"
      />
    );
    expect(screen.getByText('1 of 1 students finished')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Class'), { target: { value: '' } });
    expect(screen.getByText('2 of 2 students finished')).toBeInTheDocument();
  });
});
