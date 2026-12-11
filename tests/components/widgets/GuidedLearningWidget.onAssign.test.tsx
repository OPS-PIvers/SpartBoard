/**
 * M17 §5 B3 — GuidedLearningWidget's real assign wiring (`performAssign`).
 * Mirrors the VideoActivityWidget onAssign fix (origin/m17/b3-va,
 * commit 45ad9a1c): the CF is called ONLY when `targetMode === 'students'`
 * — a class-wide assignment, even with a Schedule window set, must make
 * zero `setAssignmentTargetsV1` calls, since window fields already land
 * on the session/assignment docs via `createSession`/`createAssignment`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from '@testing-library/react';
import { httpsCallable } from 'firebase/functions';

import { GuidedLearningWidget } from '@/components/widgets/GuidedLearning/Widget';
import type {
  WidgetData,
  GuidedLearningSetMetadata,
  GuidedLearningConfig,
  ClassRoster,
} from '@/types';

vi.mock('@/config/firebase', () => ({
  db: { __mock: 'db' },
  functions: { __mock: 'functions' },
  isAuthBypass: false,
}));

const mockUpdateDoc = vi.fn((..._args: unknown[]): Promise<void> =>
  Promise.resolve()
);
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((..._args: unknown[]) => ({ __mockDocRefArgs: _args })),
  updateDoc: (...args: unknown[]): Promise<void> => mockUpdateDoc(...args),
  writeBatch: vi.fn(),
}));

const mockCallable = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => mockCallable),
}));

const addToast = vi.fn();
const updateWidget = vi.fn();
const ROSTER: ClassRoster = {
  id: 'roster-1',
  name: 'Period 1',
  driveFileId: null,
  studentCount: 1,
  createdAt: 1000,
  defaultOverridesByStudentId: { 'stu-1': { timeMultiplier: 2 } },
  students: [
    {
      id: 'stu-1',
      firstName: 'Ada',
      lastName: 'Lovelace',
      pin: '01',
      classLinkSourcedId: 'SID-1',
    },
  ],
} as unknown as ClassRoster;

const PERIOD_ROSTER = {
  id: 'roster-2',
  name: 'Period 3',
  driveFileId: null,
  studentCount: 0,
  createdAt: 1000,
  classlinkClassId: 'cl-3',
  students: [],
} as unknown as ClassRoster;
const extraRosters: ClassRoster[] = [];
const periodCtx: { current: unknown } = { current: undefined };
vi.mock('@/hooks/useTeacherBellPeriods', () => ({
  useAssignPeriodAccess: () => periodCtx.current,
}));

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    updateWidget,
    addToast,
    updateRoster: vi.fn(),
    rosters: [ROSTER, ...extraRosters],
  }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'teacher-1', displayName: 'Test Teacher' },
    isAdmin: false,
    getAssignmentMode: () => 'graded',
    canAccessFeature: (id: string) => id === 'anonymous-join',
  }),
}));

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));

const SET_META: GuidedLearningSetMetadata = {
  id: 'gl-1',
  title: 'Fractions Warmup',
  driveFileId: 'drive-1',
  slideCount: 3,
  createdAt: 1000,
  updatedAt: 2000,
} as unknown as GuidedLearningSetMetadata;

vi.mock('@/hooks/useGuidedLearning', () => ({
  useGuidedLearning: () => ({
    sets: [SET_META],
    buildingSets: [],
    loading: false,
    buildingLoading: false,
    isDriveConnected: true,
    saveSet: vi.fn(),
    loadSetData: vi.fn().mockResolvedValue({
      id: 'gl-1',
      title: 'Fractions Warmup',
      slides: [],
    }),
    deleteSet: vi.fn(),
    duplicateSet: vi.fn(),
    saveBuildingSet: vi.fn(),
    deleteBuildingSet: vi.fn(),
    watchSetRevision: () => () => () => undefined,
    duplicateBuildingSet: vi.fn(),
  }),
}));

const createSession = vi
  .fn()
  .mockResolvedValue('https://spartboard.app/guided-learning/session-1');
vi.mock('@/hooks/useGuidedLearningSession', () => ({
  useGuidedLearningSessionTeacher: () => ({ createSession }),
}));

const createAssignment = vi.fn().mockResolvedValue(undefined);
vi.mock('@/hooks/useGuidedLearningAssignments', () => ({
  useGuidedLearningAssignments: () => ({
    assignments: [],
    loading: false,
    createAssignment,
    archiveAssignment: vi.fn(),
    unarchiveAssignment: vi.fn(),
    deleteAssignment: vi.fn(),
    publishAssignmentScores: vi.fn(),
    unpublishAssignmentScores: vi.fn(),
  }),
}));

vi.mock('@/hooks/useFolders', () => ({
  useFolders: () => ({ folders: [], moveItem: vi.fn() }),
}));

// Stub the manager UI down to a single "Assign" button — this test targets
// the widget's own onAssign wiring (CF gating), not the manager's list/menu
// chrome, which has its own dedicated tests.
vi.mock(
  '@/components/widgets/GuidedLearning/components/GuidedLearningManager',
  () => ({
    GuidedLearningManager: (props: {
      onAssign: (setId: string, driveFileId?: string) => void;
    }) => (
      <button type="button" onClick={() => props.onAssign('gl-1', 'drive-1')}>
        Assign
      </button>
    ),
  })
);

function makeWidget(config: Partial<GuidedLearningConfig> = {}): WidgetData {
  return {
    id: 'widget-1',
    type: 'guidedLearning',
    x: 0,
    y: 0,
    w: 400,
    h: 300,
    z: 1,
    config: { view: 'library', ...config },
  } as unknown as WidgetData;
}

async function openAssignModal(config: Partial<GuidedLearningConfig> = {}) {
  render(<GuidedLearningWidget widget={makeWidget(config)} />);
  const assignBtn = await screen.findByRole('button', { name: /^assign$/i });
  fireEvent.click(assignBtn);
  return screen.findByRole('dialog', { name: /fractions warmup/i });
}

function confirmAssign(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: /^assign$/i }));
}

beforeEach(() => {
  vi.clearAllMocks();
  extraRosters.length = 0;
  periodCtx.current = undefined;
  createSession.mockResolvedValue(
    'https://spartboard.app/guided-learning/session-1'
  );
  createAssignment.mockResolvedValue(undefined);
});

const STUDENT_LINK = new URL(
  '/guided-learning/session-1',
  'https://spartboard.app'
).href;

describe('GuidedLearningWidget onAssign — class-wide flow', () => {
  it('never calls setAssignmentTargetsV1 for a class-wide assignment', async () => {
    const dialog = await openAssignModal();
    confirmAssign(dialog);

    await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    expect(httpsCallable).not.toHaveBeenCalled();
  });

  it('never calls setAssignmentTargetsV1 even with the Availability window', async () => {
    const dialog = await openAssignModal();
    confirmAssign(dialog);

    await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    expect(httpsCallable).not.toHaveBeenCalled();
    // Window still reaches the assignment doc through the normal path.
    expect(createAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ openAt: expect.any(Number) })
    );
  });
});

describe('GuidedLearningWidget onAssign — individual targeting', () => {
  it('calls setAssignmentTargetsV1 when targetMode is students', async () => {
    mockCallable.mockResolvedValue({ data: { skipped: [] } });
    // Period 1's roster carries a standing accommodation (M17 class mode).
    const dialog = await openAssignModal({
      lastRosterIdsBySetId: { 'gl-1': ['roster-1'] },
    });
    confirmAssign(dialog);

    await waitFor(() =>
      expect(httpsCallable).toHaveBeenCalledWith(
        expect.anything(),
        'setAssignmentTargetsV1'
      )
    );
    expect(mockCallable).toHaveBeenCalledWith(
      expect.objectContaining({
        assignmentId: 'session-1',
        kind: 'guided-learning',
      })
    );
  });
});

describe('GuidedLearningWidget onAssign — per-period access', () => {
  const ctx = () => ({
    bellOptions: [],
    bellWindow: () => null,
    onTagRoster: vi.fn(),
  });

  it('gives each checked class its own period and no shared window', async () => {
    extraRosters.push(PERIOD_ROSTER);
    periodCtx.current = ctx();
    const dialog = await openAssignModal({
      lastRosterIdsBySetId: { 'gl-1': ['roster-1', 'roster-2'] },
    });
    confirmAssign(dialog);

    await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    const [, , , , , window, , periodGate] = createSession.mock.calls[0] as [
      unknown,
      unknown,
      unknown,
      unknown,
      unknown,
      { openAt?: number; closeAt?: number },
      unknown,
      {
        accessMode: string;
        periodAccess: Record<string, { state: string; label: string }>;
      },
    ];
    expect(periodGate.accessMode).toBe('assignment');
    expect(Object.keys(periodGate.periodAccess).sort()).toEqual([
      'cl-3',
      'roster:roster-1',
    ]);
    expect(periodGate.periodAccess['cl-3']).toMatchObject({
      state: 'open',
      label: 'Period 3',
    });
    expect(window.openAt).toBeUndefined();
    await waitFor(() => expect(createAssignment).toHaveBeenCalledOnce());
    const input = createAssignment.mock.calls[0][0] as Record<string, unknown>;
    expect(input.periodGate).toEqual(periodGate);
    expect(input.openAt).toBeUndefined();
  });

  it('keeps a single class on the legacy session', async () => {
    periodCtx.current = ctx();
    const dialog = await openAssignModal({
      lastRosterIdsBySetId: { 'gl-1': ['roster-1'] },
    });
    confirmAssign(dialog);

    await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    expect(createSession.mock.calls[0][7]).toBeUndefined();
    expect(createAssignment.mock.calls[0][0]).not.toHaveProperty('periodGate');
  });

  it('gives several classes their own periods without bell periods', async () => {
    extraRosters.push(PERIOD_ROSTER);
    const dialog = await openAssignModal({
      lastRosterIdsBySetId: { 'gl-1': ['roster-1', 'roster-2'] },
    });
    confirmAssign(dialog);

    await waitFor(() => expect(createSession).toHaveBeenCalledOnce());
    const gate = createSession.mock.calls[0][7] as {
      accessMode: string;
      periodAccess: object;
    };
    expect(gate.accessMode).toBe('assignment');
    expect(Object.keys(gate.periodAccess)).toHaveLength(2);
  });
});

describe('GuidedLearningWidget onAssign — clipboard denied', () => {
  it('keeps the created assignment and shows its link instead of a failure toast', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const dialog = await openAssignModal();
    confirmAssign(dialog);

    await waitFor(() => expect(writeText).toHaveBeenCalled());
    await waitFor(() => expect(addToast).toHaveBeenCalled());
    const toasts = addToast.mock.calls.map(([msg, tone]) => ({ msg, tone }));
    expect(toasts.some((t) => t.tone === 'error')).toBe(false);
    expect(
      toasts.some((t) =>
        String(t.msg)
          .split(/\s+/)
          .some((word) => word === STUDENT_LINK)
      )
    ).toBe(true);
  });
});
