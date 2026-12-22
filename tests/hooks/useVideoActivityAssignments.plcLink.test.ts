import React from 'react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { AuthContext } from '@/context/AuthContextValue';
import type { PlcLinkage, VideoActivityAssignmentSettings } from '@/types';

const DELETE_FIELD_SENTINEL = { __deleteFieldSentinel: true };

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  orderBy: vi.fn(),
  runTransaction: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

vi.mock('@/hooks/useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));

vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: vi.fn(() => Promise.resolve()),
  mirrorPlcAssignmentStatus: vi.fn(() => Promise.resolve()),
}));

const mockCollection = collection as Mock;
const mockDoc = doc as Mock;
const mockGetDoc = getDoc as Mock;
const mockOnSnapshot = onSnapshot as Mock;
const mockWriteBatch = writeBatch as Mock;

const TEACHER_UID = 'teacher-1';
const PLC: PlcLinkage = {
  id: 'plc-1',
  name: 'Grade 7 Science',
  memberEmails: ['a@example.com'],
};

const ACTIVITY = {
  id: 'activity-1',
  title: 'Why does the sun shine?',
  driveFileId: 'drive-1',
  youtubeUrl: 'https://youtube.com/watch?v=abc',
  questions: [],
};

const SETTINGS: VideoActivityAssignmentSettings = {
  className: 'Period 1',
  sessionSettings: {
    autoPlay: true,
    requireCorrectAnswer: false,
    allowSkipping: false,
  },
};

function authWrapper(videoResultsOn: boolean) {
  const value = {
    canAccessFeature: (id: string) =>
      videoResultsOn && id === 'plc-video-results',
  } as unknown as React.ContextType<typeof AuthContext>;
  const Wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(AuthContext.Provider, { value }, children);
  return Wrapper;
}

const batchSet = vi.fn();
const batchUpdate = vi.fn();
const batchCommit = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  mockDoc.mockImplementation((_db: unknown, ...segs: string[]) =>
    segs.join('/')
  );
  mockCollection.mockReturnValue('coll-ref');
  mockOnSnapshot.mockReturnValue(() => undefined);
  batchSet.mockReset();
  batchUpdate.mockReset();
  batchCommit.mockReset().mockResolvedValue(undefined);
  mockWriteBatch.mockReturnValue({
    set: batchSet,
    update: batchUpdate,
    commit: batchCommit,
  });
});

function sessionWrite(): Record<string, unknown> {
  const call = batchSet.mock.calls.find(
    ([path]) => String(path).split('/').length === 2
  );
  if (!call) throw new Error('no session write');
  return call[1] as Record<string, unknown>;
}

describe('useVideoActivityAssignments PLC link on create', () => {
  it('stamps the PLC and the synced group on the session', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(true) }
    );
    await act(async () => {
      await result.current.createAssignment(
        { ...ACTIVITY, syncGroupId: 'group-9' },
        { ...SETTINGS, plc: PLC }
      );
    });
    const session = sessionWrite();
    expect(session).toMatchObject({
      plcId: 'plc-1',
      syncGroupId: 'group-9',
    });
    expect(typeof session.plcLinkedAt).toBe('number');
  });

  it('falls back to the activity id when the activity has no synced group', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(true) }
    );
    await act(async () => {
      await result.current.createAssignment(ACTIVITY, {
        ...SETTINGS,
        plc: PLC,
      });
    });
    expect(sessionWrite()).toMatchObject({
      plcId: 'plc-1',
      syncGroupId: 'activity-1',
    });
  });

  it('leaves the session unlinked while the preview is off', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(false) }
    );
    await act(async () => {
      await result.current.createAssignment(
        { ...ACTIVITY, syncGroupId: 'group-9' },
        { ...SETTINGS, plc: PLC }
      );
    });
    const session = sessionWrite();
    expect(session).not.toHaveProperty('plcId');
    expect(session).not.toHaveProperty('syncGroupId');
    expect(session).not.toHaveProperty('plcLinkedAt');
  });

  it('leaves a session without a PLC unlinked', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(true) }
    );
    await act(async () => {
      await result.current.createAssignment(
        { ...ACTIVITY, syncGroupId: 'group-9' },
        SETTINGS
      );
    });
    expect(sessionWrite()).not.toHaveProperty('plcId');
  });
});

describe('useVideoActivityAssignments PLC link after create', () => {
  function sessionPatch(): Record<string, unknown> {
    const call = batchUpdate.mock.calls.find(
      ([path]) => path === 'video_activity_sessions/assignment-1'
    );
    if (!call) throw new Error('no session update');
    return call[1] as Record<string, unknown>;
  }
  function assignmentPatch(): Record<string, unknown> {
    const call = batchUpdate.mock.calls.find(
      ([path]) =>
        path === `users/${TEACHER_UID}/video_activity_assignments/assignment-1`
    );
    if (!call) throw new Error('no assignment update');
    return call[1] as Record<string, unknown>;
  }

  it('links an existing assignment to the synced group of its activity', async () => {
    mockGetDoc.mockImplementation((path: string) =>
      Promise.resolve({
        data: () =>
          path.endsWith('/video_activity_assignments/assignment-1')
            ? { activityId: 'activity-1' }
            : path.endsWith('/video_activities/activity-1')
              ? { sync: { groupId: 'group-9', lastSyncedVersion: 1 } }
              : undefined,
      })
    );
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(true) }
    );
    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        plc: PLC,
      });
    });
    expect(assignmentPatch()).toMatchObject({ plc: PLC });
    expect(sessionPatch()).toMatchObject({
      plcId: 'plc-1',
      syncGroupId: 'group-9',
    });
    expect(typeof sessionPatch().plcLinkedAt).toBe('number');
  });

  it('does not link an existing assignment while the preview is off', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(false) }
    );
    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        plc: PLC,
      });
    });
    expect(mockGetDoc).not.toHaveBeenCalled();
    expect(
      batchUpdate.mock.calls.some(
        ([path]) => path === 'video_activity_sessions/assignment-1'
      )
    ).toBe(false);
  });

  it('clears the PLC from the assignment and the session', async () => {
    const { result } = renderHook(
      () => useVideoActivityAssignments(TEACHER_UID),
      { wrapper: authWrapper(false) }
    );
    await act(async () => {
      await result.current.updateAssignmentSettings('assignment-1', {
        plc: undefined,
      });
    });
    expect(assignmentPatch().plc).toBe(DELETE_FIELD_SENTINEL);
    expect(sessionPatch()).toMatchObject({
      plcId: DELETE_FIELD_SENTINEL,
      syncGroupId: DELETE_FIELD_SENTINEL,
      plcLinkedAt: DELETE_FIELD_SENTINEL,
    });
  });
});
