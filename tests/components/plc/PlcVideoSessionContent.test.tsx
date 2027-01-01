import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  beforeAll,
  type Mock,
} from 'vitest';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import i18n from 'i18next';
import { getDoc } from 'firebase/firestore';
import { PlcVideoSessionContent } from '@/components/plc/assignments/PlcVideoSessionContent';
import type { VideoActivityAssignment } from '@/types';

beforeAll(() => {
  void i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: {} } },
    interpolation: { escapeValue: false },
  });
});

vi.mock('@/config/firebase', () => ({
  db: { __mock: 'db' },
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  getDoc: vi.fn(),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'teacher-1' } }),
}));

const addToast = vi.fn();
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast }),
}));

vi.mock('@/utils/logError', () => ({
  logError: vi.fn(),
}));

let assignmentsState: {
  assignments: VideoActivityAssignment[];
  loading: boolean;
};
vi.mock('@/hooks/useVideoActivityAssignments', () => ({
  useVideoActivityAssignments: () => ({
    ...assignmentsState,
    pauseAssignment: vi.fn().mockResolvedValue(undefined),
    resumeAssignment: vi.fn().mockResolvedValue(undefined),
    deactivateAssignment: vi.fn().mockResolvedValue(undefined),
  }),
}));

let teacherSessionState: {
  responses: unknown[];
  liveSession: { id: string } | null;
  error: string | null;
};
const subscribeToSession = vi.fn();
const unsubscribeFromSession = vi.fn();
const unlockStudentAttempt = vi.fn();
vi.mock('@/hooks/useVideoActivitySession', () => ({
  useVideoActivitySessionTeacher: () => ({
    ...teacherSessionState,
    subscribeToSession,
    unsubscribeFromSession,
    unlockStudentAttempt,
  }),
}));

vi.mock(
  '@/components/widgets/VideoActivityWidget/components/VideoActivityLiveMonitor',
  () => ({
    VideoActivityLiveMonitor: ({ session }: { session: { id: string } }) => (
      <div data-testid="live-monitor" data-session-id={session.id} />
    ),
  })
);
vi.mock('@/components/widgets/VideoActivityWidget/components/Results', () => ({
  Results: ({ session }: { session: { id: string } }) => (
    <div data-testid="results" data-session-id={session.id} />
  ),
}));

const mockGetDoc = getDoc as Mock;

const ASSIGNMENT_ID = 'assign-1';

const assignment = {
  id: ASSIGNMENT_ID,
  activityTitle: 'Phase Changes',
  plc: { id: 'plc-1' },
} as unknown as VideoActivityAssignment;

const existingSnap = (data: Record<string, unknown>) => ({
  exists: () => true,
  data: () => data,
});
const missingSnap = () => ({ exists: () => false, data: () => undefined });

function deferredSnap<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const renderSubject = (
  props: Partial<React.ComponentProps<typeof PlcVideoSessionContent>> = {}
) =>
  render(
    <I18nextProvider i18n={i18n}>
      <PlcVideoSessionContent
        assignmentId={ASSIGNMENT_ID}
        view="monitor"
        onClose={() => undefined}
        {...props}
      />
    </I18nextProvider>
  );

beforeEach(() => {
  vi.clearAllMocks();
  assignmentsState = { assignments: [assignment], loading: false };
  teacherSessionState = { responses: [], liveSession: null, error: null };
});

describe('PlcVideoSessionContent state machine', () => {
  it('shows the loading spinner before getDoc resolves and with no live session', () => {
    const deferred = deferredSnap<ReturnType<typeof existingSnap>>();
    mockGetDoc.mockReturnValue(deferred.promise);

    renderSubject();

    expect(
      screen.getByRole('status', { name: /Loading/i })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('live-monitor')).not.toBeInTheDocument();
  });

  it('renders the "Assignment unavailable" branch when assignment is absent and session is missing', async () => {
    assignmentsState = { assignments: [], loading: false };
    mockGetDoc.mockResolvedValue(missingSnap());

    renderSubject();

    await waitFor(() => {
      expect(screen.getByText(/Assignment unavailable/i)).toBeInTheDocument();
    });
  });

  it('renders the "Session not available" branch when assignment exists but session doc is missing', async () => {
    mockGetDoc.mockResolvedValue(missingSnap());

    renderSubject();

    await waitFor(() => {
      expect(screen.getByText(/Session not available/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Loading/i)).not.toBeInTheDocument();
  });

  it('renders the error branch (not the spinner) when the live listener reports an error', () => {
    teacherSessionState = {
      responses: [],
      liveSession: null,
      error: 'permission-denied',
    };
    mockGetDoc.mockReturnValue(deferredSnap().promise);

    renderSubject();

    expect(screen.getByText(/Could not load/i)).toBeInTheDocument();
    expect(screen.queryByText(/Loading/i)).not.toBeInTheDocument();
  });

  it('renders the monitor when the fetched session exists (view=monitor)', async () => {
    mockGetDoc.mockResolvedValue(existingSnap({ id: ASSIGNMENT_ID }));

    renderSubject({ view: 'monitor' });

    await waitFor(() => {
      expect(screen.getByTestId('live-monitor')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('results')).not.toBeInTheDocument();
  });

  it('renders Results when the fetched session exists (view=results)', async () => {
    mockGetDoc.mockResolvedValue(existingSnap({ id: ASSIGNMENT_ID }));

    renderSubject({ view: 'results' });

    await waitFor(() => {
      expect(screen.getByTestId('results')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('live-monitor')).not.toBeInTheDocument();
  });

  it('renders the monitor from a matching liveSession even before getDoc resolves', () => {
    teacherSessionState = {
      responses: [],
      liveSession: { id: ASSIGNMENT_ID },
      error: null,
    };
    mockGetDoc.mockReturnValue(deferredSnap().promise);

    renderSubject({ view: 'monitor' });

    expect(screen.getByTestId('live-monitor')).toBeInTheDocument();
  });

  it('ignores a stale getDoc that resolves for a previous assignmentId (fetchAttemptRef guard)', async () => {
    assignmentsState = {
      assignments: [
        assignment,
        {
          id: 'assign-2',
          plc: { id: 'plc-1' },
        } as unknown as VideoActivityAssignment,
      ],
      loading: false,
    };
    const stale = deferredSnap<ReturnType<typeof existingSnap>>();
    mockGetDoc
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValueOnce(missingSnap());

    const { rerender } = renderSubject({ assignmentId: 'assign-1' });

    rerender(
      <I18nextProvider i18n={i18n}>
        <PlcVideoSessionContent
          assignmentId="assign-2"
          view="monitor"
          onClose={() => undefined}
        />
      </I18nextProvider>
    );

    stale.resolve(existingSnap({ id: 'assign-1' }));

    await waitFor(() => {
      expect(screen.getByText(/Session not available/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('live-monitor')).not.toBeInTheDocument();
  });
});
