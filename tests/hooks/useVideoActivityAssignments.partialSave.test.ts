/** A Settings save whose batch committed but whose pointer update failed must say so. */

import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { collection, doc, onSnapshot, writeBatch } from 'firebase/firestore';
import {
  PartialSettingsSaveError,
  useVideoActivityAssignments,
} from '@/hooks/useVideoActivityAssignments';

const setAssignmentTargets = vi.fn();

vi.mock('@/hooks/useSetAssignmentTargets', () => ({
  useSetAssignmentTargets: () => ({ setAssignmentTargets }),
}));

vi.mock('firebase/firestore', () => ({
  addDoc: vi.fn(),
  collection: vi.fn(),
  deleteField: vi.fn(),
  doc: vi.fn(),
  documentId: vi.fn(),
  FieldPath: class {},
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/config/firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('@/hooks/useSessionViewCount', () => ({
  invalidateSessionViewCount: vi.fn(),
}));
vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  callJoinSyncedVideoActivityGroup: vi.fn(),
  callLeaveSyncedVideoActivityGroup: vi.fn(),
  createSyncedVideoActivityGroup: vi.fn(),
  pullSyncedVideoActivityContent: vi.fn(),
  isSyncedVideoActivityGroupParticipant: vi.fn(),
}));

const ACCOMMODATED = {
  createdAt: 1,
  targetMode: 'class',
  targetStudents: [{ kind: 'test', email: 's@example.org' }],
};

describe('useVideoActivityAssignments.updateAssignmentSettings: pointer failure', () => {
  const commit = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    commit.mockResolvedValue(undefined);
    (doc as Mock).mockImplementation((_db: unknown, ...segs: string[]) =>
      segs.join('/')
    );
    (collection as Mock).mockReturnValue('coll-ref');
    (onSnapshot as Mock).mockImplementation(
      (_q: unknown, onNext: (snap: unknown) => void) => {
        onNext({ docs: [{ id: 'a-1', data: () => ACCOMMODATED }] });
        return () => undefined;
      }
    );
    (writeBatch as Mock).mockReturnValue({
      set: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      commit,
    });
  });

  const save = async (patch: { dueAt: number }) => {
    const { result } = renderHook(() => useVideoActivityAssignments('t-1'));
    await waitFor(() => expect(result.current.assignments).toHaveLength(1));
    return result.current.updateAssignmentSettings('a-1', patch);
  };

  it('throws a partial-save error when only the pointer update fails', async () => {
    setAssignmentTargets.mockRejectedValue(new Error('network'));
    await expect(save({ dueAt: 5 })).rejects.toBeInstanceOf(
      PartialSettingsSaveError
    );
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('keeps the plain error when the batch itself fails', async () => {
    commit.mockRejectedValue(new Error('denied'));
    const failure = await save({ dueAt: 5 }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(PartialSettingsSaveError);
    expect(setAssignmentTargets).not.toHaveBeenCalled();
  });
});
