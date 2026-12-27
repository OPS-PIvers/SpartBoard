import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from 'firebase/auth';
import { linkVideoAssignmentToPlc } from '@/components/widgets/VideoActivityWidget/videoAssignmentPlcLink';
import {
  callLeaveSyncedVideoActivityGroup,
  createSyncedVideoActivityGroup,
} from '@/hooks/useSyncedVideoActivityGroups';
import { writePlcAssignmentIndexEntry } from '@/hooks/usePlcAssignmentIndex';
import type {
  Plc,
  VideoActivityAssignment,
  VideoActivityData,
  VideoActivityMetadata,
} from '@/types';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));

const sessionData = vi.hoisted(() => ({
  current: undefined as Record<string, unknown> | undefined,
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db: unknown, ...segs: string[]) => segs.join('/')),
  getDoc: vi.fn(() => Promise.resolve({ data: () => sessionData.current })),
}));

vi.mock('@/hooks/useSyncedVideoActivityGroups', () => ({
  createSyncedVideoActivityGroup: vi.fn(() => Promise.resolve()),
  callLeaveSyncedVideoActivityGroup: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/hooks/usePlcVideoActivities', () => ({
  writePlcVideoActivityEntry: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: vi.fn(() => Promise.resolve()),
}));

const data: VideoActivityData = {
  id: 'act-1',
  title: 'Cells',
  youtubeUrl: 'https://youtube.com/watch?v=abc',
  questions: [],
  createdAt: 1,
  updatedAt: 1,
};

const unsyncedMeta = {
  id: 'act-1',
  title: 'Cells',
  driveFileId: 'drive-1',
} as VideoActivityMetadata;

const assignment = {
  id: 'session-1',
  activityId: 'act-1',
  activityTitle: 'Cells',
  activityDriveFileId: 'drive-1',
  teacherUid: 'teacher-1',
  status: 'paused',
  createdAt: 42,
  updatedAt: 42,
} as VideoActivityAssignment;

const plc = {
  id: 'plc-1',
  name: 'Grade 7 Science',
  memberEmails: ['a@example.com'],
} as unknown as Plc;

const user = {
  uid: 'teacher-1',
  displayName: 'Pat Teacher',
  email: 'Pat@Example.com',
} as User;

function makeDeps(activities: VideoActivityMetadata[]) {
  return {
    user,
    activities,
    loadActivityData: vi.fn(() => Promise.resolve(data)),
    plcSync: {
      attachSyncLinkage: vi.fn(() => Promise.resolve()),
      detachSyncLinkage: vi.fn(() => Promise.resolve()),
    },
    updateAssignmentSettings: vi.fn(() => Promise.resolve()),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sessionData.current = undefined;
});

describe('linkVideoAssignmentToPlc', () => {
  it('mints a synced group for an unsynced activity before stamping the link', async () => {
    const deps = makeDeps([unsyncedMeta]);
    await linkVideoAssignmentToPlc(deps, assignment, plc);
    expect(createSyncedVideoActivityGroup).toHaveBeenCalledOnce();
    expect(deps.plcSync.attachSyncLinkage).toHaveBeenCalledWith(
      'act-1',
      expect.objectContaining({ lastSyncedVersion: 1 })
    );
    expect(deps.updateAssignmentSettings).toHaveBeenCalledWith('session-1', {
      plc: {
        id: 'plc-1',
        name: 'Grade 7 Science',
        memberEmails: expect.any(Array) as unknown,
      },
    });
    const attachOrder =
      deps.plcSync.attachSyncLinkage.mock.invocationCallOrder[0];
    const updateOrder =
      deps.updateAssignmentSettings.mock.invocationCallOrder[0];
    expect(attachOrder).toBeLessThan(updateOrder);
  });

  it('writes the group assignment index entry', async () => {
    await linkVideoAssignmentToPlc(makeDeps([unsyncedMeta]), assignment, plc);
    expect(writePlcAssignmentIndexEntry).toHaveBeenCalledWith('plc-1', {
      id: 'session-1',
      kind: 'video-activity',
      ownerUid: 'teacher-1',
      ownerName: 'Pat Teacher',
      ownerEmail: 'pat@example.com',
      title: 'Cells',
      sheetUrl: '',
      status: 'paused',
      createdAt: 42,
    });
  });

  it('keeps the existing group for a synced activity', async () => {
    const deps = makeDeps([
      { ...unsyncedMeta, sync: { groupId: 'group-9', lastSyncedVersion: 3 } },
    ]);
    await linkVideoAssignmentToPlc(deps, assignment, plc);
    expect(createSyncedVideoActivityGroup).not.toHaveBeenCalled();
    expect(deps.loadActivityData).not.toHaveBeenCalled();
    expect(deps.updateAssignmentSettings).toHaveBeenCalledOnce();
  });

  it('rolls back a minted group and writes no index entry when the link fails', async () => {
    const deps = makeDeps([unsyncedMeta]);
    deps.updateAssignmentSettings.mockRejectedValueOnce(new Error('denied'));
    await expect(
      linkVideoAssignmentToPlc(deps, assignment, plc)
    ).rejects.toThrow('denied');
    expect(deps.plcSync.detachSyncLinkage).toHaveBeenCalledOnce();
    expect(callLeaveSyncedVideoActivityGroup).toHaveBeenCalledOnce();
    expect(writePlcAssignmentIndexEntry).not.toHaveBeenCalled();
  });

  it('mints no group when only the Drive file matches', async () => {
    const deps = makeDeps([{ ...unsyncedMeta, id: 'other-activity' }]);
    await linkVideoAssignmentToPlc(deps, assignment, plc);
    expect(createSyncedVideoActivityGroup).not.toHaveBeenCalled();
    expect(deps.updateAssignmentSettings).toHaveBeenCalledOnce();
  });

  it('still links when minting the group fails', async () => {
    vi.mocked(createSyncedVideoActivityGroup).mockRejectedValueOnce(
      new Error('offline')
    );
    const deps = makeDeps([unsyncedMeta]);
    await linkVideoAssignmentToPlc(deps, assignment, plc);
    expect(deps.updateAssignmentSettings).toHaveBeenCalledOnce();
    expect(writePlcAssignmentIndexEntry).toHaveBeenCalledOnce();
  });

  describe('an assignment that already names the group', () => {
    const linkedAssignment = {
      ...assignment,
      plc: { id: 'plc-1', name: 'Grade 7 Science', memberEmails: [] },
    };

    it('only rewrites the index entry when the session is linked', async () => {
      sessionData.current = { plcId: 'plc-1', syncGroupId: 'act-1' };
      const deps = makeDeps([unsyncedMeta]);
      await linkVideoAssignmentToPlc(deps, linkedAssignment, plc);
      expect(createSyncedVideoActivityGroup).not.toHaveBeenCalled();
      expect(deps.plcSync.attachSyncLinkage).not.toHaveBeenCalled();
      expect(deps.updateAssignmentSettings).not.toHaveBeenCalled();
      expect(writePlcAssignmentIndexEntry).toHaveBeenCalledWith(
        'plc-1',
        expect.objectContaining({ id: 'session-1', createdAt: 42 })
      );
    });

    it('runs the full link for a session with no group link', async () => {
      sessionData.current = { status: 'active' };
      const deps = makeDeps([unsyncedMeta]);
      await linkVideoAssignmentToPlc(deps, linkedAssignment, plc);
      expect(createSyncedVideoActivityGroup).toHaveBeenCalledOnce();
      expect(deps.updateAssignmentSettings).toHaveBeenCalledWith(
        'session-1',
        expect.objectContaining({
          plc: expect.objectContaining({ id: 'plc-1' }) as unknown,
        })
      );
      expect(writePlcAssignmentIndexEntry).toHaveBeenCalledOnce();
    });
  });
});
