/** Settings edited on a live assignment must reach its session doc, which students read. */

import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { collection, doc, onSnapshot, writeBatch } from 'firebase/firestore';
import { createElement } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { sessionOptionsToSessionPatch } from '@/hooks/quizAssignments/sessionPatch';

const setAssignmentTargets = vi.fn();

vi.mock('@/hooks/useSetAssignmentTargets', () => ({
  useSetAssignmentTargets: () => ({ setAssignmentTargets }),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  deleteField: vi.fn(() => ({ __deleteFieldSentinel: true })),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  addDoc: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  serverTimestamp: vi.fn(() => ({ __serverTimestamp: true })),
  Timestamp: { fromMillis: vi.fn((ms: number) => ({ __ts: ms })) },
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  callJoinSyncedQuizGroup: vi.fn(),
  callLeaveSyncedQuizGroup: vi.fn(),
  createSyncedQuizGroup: vi.fn(),
  pullSyncedQuizContent: vi.fn(),
  publishSyncedQuiz: vi.fn(),
  useSyncedQuizGroupsByIds: vi.fn(() => ({
    groups: new Map(),
    loading: false,
  })),
  SyncedQuizVersionConflictError: class extends Error {},
}));

vi.mock('@/config/firebase', () => ({
  db: {},
  isAuthBypass: false,
  auth: { currentUser: { displayName: 'Alice', email: 'alice@example.com' } },
}));

vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: vi.fn().mockResolvedValue(undefined),
  mirrorPlcAssignmentStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/hooks/usePlcAssignments', () => ({
  writePlcAssignmentTemplate: vi.fn().mockResolvedValue(undefined),
}));

const timeLimitWrapper = ({ children }: { children: React.ReactNode }) =>
  createElement(
    AuthContext.Provider,
    {
      value: {
        canAccessFeature: (id: string) => id === 'quiz-time-limit',
      } as unknown as NonNullable<React.ContextType<typeof AuthContext>>,
    },
    children
  );

const LIVE = {
  id: 'a-1',
  createdAt: 1,
  quizTitle: 'Live Quiz',
  sessionOptions: { tabWarningsEnabled: true, shuffleQuestions: true },
  attemptLimit: 1,
};

describe('useQuizAssignments.updateAssignmentSettings — live session mirror', () => {
  const batchUpdate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    (doc as Mock).mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    (collection as Mock).mockReturnValue('coll-ref');
    (onSnapshot as Mock).mockImplementation(
      (_q: unknown, onNext: (snap: unknown) => void) => {
        onNext({
          docs: [LIVE].map(({ id, ...data }) => ({ id, data: () => data })),
        });
        return () => undefined;
      }
    );
    (writeBatch as Mock).mockReturnValue({
      set: vi.fn(),
      update: batchUpdate,
      delete: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('writes an edited tab warnings value to both docs', async () => {
    const { result } = renderHook(() => useQuizAssignments('teacher-1'));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    await act(async () => {
      await result.current.updateAssignmentSettings('a-1', {
        sessionOptionEdits: { blockCopyPaste: true, tabWarningsEnabled: false },
      });
    });
    const sessionPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'quiz_sessions/a-1'
    )?.[1] as Record<string, unknown>;
    expect(sessionPatch).toEqual(
      expect.objectContaining({
        blockCopyPaste: true,
        tabWarningsEnabled: false,
      })
    );
    expect(sessionPatch).not.toHaveProperty('shuffleQuestions');
  });

  it('deletes a removed option key instead of writing null', async () => {
    const { result } = renderHook(() => useQuizAssignments('teacher-1'));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    await act(async () => {
      await result.current.updateAssignmentSettings('a-1', {
        sessionOptionEdits: { focusLevel: undefined },
      });
    });
    const assignmentPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'users/teacher-1/quiz_assignments/a-1'
    )?.[1] as Record<string, unknown>;
    expect(assignmentPatch['sessionOptions.focusLevel']).toEqual({
      __deleteFieldSentinel: true,
    });
  });

  it('clears every removed option key on the session doc too', async () => {
    const { result } = renderHook(() => useQuizAssignments('teacher-1'));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    await act(async () => {
      await result.current.updateAssignmentSettings('a-1', {
        sessionOptionEdits: {
          shuffleQuestions: undefined,
          showExplanations: undefined,
          tabWarningsEnabled: undefined,
        },
      });
    });
    const sessionPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'quiz_sessions/a-1'
    )?.[1] as Record<string, unknown>;
    const cleared = { __deleteFieldSentinel: true };
    expect(sessionPatch).toEqual(
      expect.objectContaining({
        shuffleQuestions: cleared,
        showExplanations: cleared,
        tabWarningsEnabled: cleared,
      })
    );
  });

  it('clears the session time limit when the limit is turned off', async () => {
    const { result } = renderHook(() => useQuizAssignments('teacher-1'), {
      wrapper: timeLimitWrapper,
    });
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    await act(async () => {
      await result.current.updateAssignmentSettings('a-1', {
        sessionOptionEdits: { timeLimitMinutes: undefined },
      });
    });
    const sessionPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'quiz_sessions/a-1'
    )?.[1] as Record<string, unknown>;
    expect(sessionPatch.timeLimitMinutes).toEqual({
      __deleteFieldSentinel: true,
    });
  });

  it('writes only edited option keys so a live change to another key is left alone', async () => {
    const { result } = renderHook(() => useQuizAssignments('teacher-1'));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    await act(async () => {
      await result.current.updateAssignmentSettings('a-1', {
        sessionOptionEdits: { shuffleQuestions: false },
      });
    });

    const assignmentPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'users/teacher-1/quiz_assignments/a-1'
    )?.[1] as Record<string, unknown>;
    expect(assignmentPatch['sessionOptions.shuffleQuestions']).toBe(false);
    expect(assignmentPatch).not.toHaveProperty('sessionOptions');
    expect(assignmentPatch).not.toHaveProperty(
      'sessionOptions.showResultToStudent'
    );
    const sessionPatch = batchUpdate.mock.calls.find(
      ([ref]) => ref === 'quiz_sessions/a-1'
    )?.[1] as Record<string, unknown>;
    expect(sessionPatch).toEqual(
      expect.objectContaining({ shuffleQuestions: false })
    );
    expect(sessionPatch).not.toHaveProperty('showResultToStudent');
    expect(sessionPatch).not.toHaveProperty('tabWarningsEnabled');
  });
});

describe('sessionOptionsToSessionPatch — gated keys removed on edit', () => {
  const gates = (on: boolean) => ({
    timeLimitOn: on,
    scoreOnSubmitOn: on,
    stimulusQuotesOn: on,
    pageProtectionsOn: on,
    reviewGame: true,
  });
  const removed = {
    blockCopyPaste: undefined,
    allowStimulusQuotes: undefined,
    showScoreOnSubmit: undefined,
  };
  const cleared = { __deleteFieldSentinel: true };

  it.each(['blockPrint', 'allowStimulusQuotes', 'showScoreOnSubmit'])(
    'clears %s when its gate is on',
    (key) => {
      expect(
        sessionOptionsToSessionPatch(removed, gates(true), true)[key]
      ).toEqual(cleared);
    }
  );

  it('clears the feature-gated options even when their gates are off, and leaves print protection alone', () => {
    const patch = sessionOptionsToSessionPatch(removed, gates(false), true);
    expect(patch).not.toHaveProperty('blockPrint');
    expect(patch.allowStimulusQuotes).toEqual(cleared);
    expect(patch.showScoreOnSubmit).toEqual(cleared);
  });

  it('writes a gated option only while its gate is on', () => {
    const set = { allowStimulusQuotes: true, showRightWrongOnSubmit: true };
    expect(sessionOptionsToSessionPatch(set, gates(false))).toEqual({});
    expect(sessionOptionsToSessionPatch(set, gates(true))).toEqual(set);
  });

  it('writes game extras off for a quiz assessment', () => {
    expect(
      sessionOptionsToSessionPatch(
        { speedBonusEnabled: true, soundEffectsEnabled: true },
        { ...gates(true), reviewGame: false }
      )
    ).toEqual({ speedBonusEnabled: false, soundEffectsEnabled: false });
  });
});
