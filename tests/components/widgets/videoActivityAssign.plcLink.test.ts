import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from 'firebase/auth';
import { setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { assignVideoActivity } from '@/components/widgets/VideoActivityWidget/videoActivityAssign';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import {
  callLeaveSyncedVideoActivityGroup,
  createSyncedVideoActivityGroup,
} from '@/hooks/useSyncedVideoActivityGroups';
import type {
  ClassRoster,
  Plc,
  VideoActivityData,
  VideoActivityMetadata,
} from '@/types';

const h = vi.hoisted((): { auth: { currentUser: unknown } } => ({
  auth: { currentUser: null },
}));
vi.mock('@/config/firebase', () => ({
  auth: h.auth,
  db: { __mock: 'db' },
  functions: { __mock: 'functions' },
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((..._args: unknown[]) => ({})),
  setDoc: vi.fn(() => Promise.resolve()),
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => vi.fn(() => Promise.resolve({ data: {} }))),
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
  title: 'Cell video',
  youtubeUrl: 'https://youtu.be/abc',
  questions: [],
  createdAt: 1,
  updatedAt: 1,
};

const meta = {
  id: 'act-1',
  title: 'Cell video',
  driveFileId: 'drive-1',
  sync: { groupId: 'grp-1', lastSyncedVersion: 1 },
} as unknown as VideoActivityMetadata;

const plc = {
  id: 'plc-1',
  name: 'Grade 7 Science',
  members: {},
  memberUids: [],
} as unknown as Plc;

const createSession = vi.fn((..._args: unknown[]) => Promise.resolve('sess-1'));

function deps() {
  return {
    user: { uid: 't1', displayName: 'Ada', email: 'a@x.org' } as User,
    createSession: createSession as never,
    loadActivityData: () => Promise.resolve(data),
    rosters: [],
    vaAssignmentMode: 'submissions' as const,
    defaultSessionSettings: {
      autoPlay: false,
      requireCorrectAnswer: true,
      allowSkipping: false,
    },
    addToast: vi.fn(),
  };
}

function extras(withPlc: boolean) {
  return {
    classes: { classIds: [], studentsByClass: {} },
    manualStart: false,
    plc: withPlc ? plc : null,
  };
}

beforeEach(() => {
  createSession.mockClear();
  vi.mocked(createSyncedVideoActivityGroup).mockClear();
  vi.mocked(callLeaveSyncedVideoActivityGroup).mockClear();
});

describe('assignVideoActivity PLC link', () => {
  it('passes the PLC and the synced group to createSession', async () => {
    await assignVideoActivity(
      deps(),
      meta,
      [],
      null,
      EMPTY_ASSIGN_TARGETING_VALUE,
      'student',
      extras(true)
    );
    expect(createSession.mock.calls[0][15]).toMatchObject({
      plcId: 'plc-1',
      syncGroupId: 'grp-1',
    });
  });

  it('passes no link when no PLC is picked', async () => {
    await assignVideoActivity(
      deps(),
      meta,
      [],
      null,
      EMPTY_ASSIGN_TARGETING_VALUE,
      'student',
      extras(false)
    );
    expect(createSession.mock.calls[0][15]).toBeUndefined();
  });
});

describe('assignVideoActivity audience', () => {
  const record = async (audience?: 'staff' | 'students') => {
    vi.mocked(setDoc).mockClear();
    await assignVideoActivity(
      deps(),
      meta,
      [],
      null,
      EMPTY_ASSIGN_TARGETING_VALUE,
      'student',
      { ...extras(false), audience }
    );
    return vi.mocked(setDoc).mock.calls[0][1];
  };

  it('saves staff on the teacher record, where the assigned row reads it', async () => {
    expect(await record('staff')).toMatchObject({ audience: 'staff' });
    expect(await record('students')).not.toHaveProperty('audience');
    expect(await record()).not.toHaveProperty('audience');
  });
});

describe('assignVideoActivity per-period gate', () => {
  it('keys the teacher record raw for Orono and qualified outside it', async () => {
    const roster = {
      id: 'r1',
      name: 'Period 1',
      students: [],
      classlinkClassId: 'cl-1',
    } as unknown as ClassRoster;
    for (const [email, orgId, id] of [
      ['t@orono.k12.mn.us', 'orono', 'cl-1'],
      ['t@lakev.k12.mn.us', 'lakev', 'lakev:cl-1'],
    ]) {
      vi.mocked(setDoc).mockClear();
      h.auth.currentUser = {
        email,
        getIdTokenResult: () => Promise.resolve({ claims: { orgId } }),
      };
      await assignVideoActivity(
        { ...deps(), rosters: [roster] },
        meta,
        ['r1'],
        null,
        EMPTY_ASSIGN_TARGETING_VALUE,
        'student',
        { ...extras(false), manualStart: true }
      );
      const record = vi.mocked(setDoc).mock.calls[0][1] as {
        periodAccess: object;
      };
      expect(Object.keys(record.periodAccess)).toEqual([id]);
    }
    h.auth.currentUser = null;
  });
});

describe('assignVideoActivity to a group with an unsynced activity', () => {
  const unsynced = { ...meta, sync: undefined } as VideoActivityMetadata;

  function plcSync() {
    return {
      attachSyncLinkage: vi.fn(() => Promise.resolve()),
      detachSyncLinkage: vi.fn(() => Promise.resolve()),
    };
  }

  function assign(sync: ReturnType<typeof plcSync> | undefined) {
    return assignVideoActivity(
      { ...deps(), plcSync: sync },
      unsynced,
      [],
      null,
      EMPTY_ASSIGN_TARGETING_VALUE,
      'student',
      extras(true)
    );
  }

  it('mints a synced group and links the session to it', async () => {
    const sync = plcSync();
    await assign(sync);
    expect(createSyncedVideoActivityGroup).toHaveBeenCalledWith(
      expect.objectContaining({ plcId: 'plc-1', uid: 't1' })
    );
    const groupId = vi.mocked(createSyncedVideoActivityGroup).mock.calls[0][0]
      .groupId;
    expect(sync.attachSyncLinkage).toHaveBeenCalledWith('act-1', {
      groupId,
      lastSyncedVersion: 1,
    });
    expect(createSession.mock.calls[0][15]).toMatchObject({
      syncGroupId: groupId,
    });
  });

  it('mints nothing when plcSync is absent', async () => {
    await assign(undefined);
    expect(createSyncedVideoActivityGroup).not.toHaveBeenCalled();
    expect(createSession.mock.calls[0][15]).toMatchObject({
      syncGroupId: 'act-1',
    });
  });

  it('unlinks and leaves the new group when the session fails', async () => {
    const sync = plcSync();
    createSession.mockRejectedValueOnce(new Error('nope'));
    await expect(assign(sync)).rejects.toThrow('nope');
    expect(sync.detachSyncLinkage).toHaveBeenCalledWith(
      'act-1',
      expect.any(String)
    );
    expect(callLeaveSyncedVideoActivityGroup).toHaveBeenCalled();
  });
});

describe('assignVideoActivity targeting retry', () => {
  it('shows the message again when Retry also fails', async () => {
    vi.mocked(httpsCallable).mockReturnValue(
      vi.fn(() => Promise.reject(new Error('offline'))) as never
    );
    const d = deps();
    await assignVideoActivity(
      d,
      meta,
      [],
      null,
      {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        targetMode: 'students',
        targetStudents: [{ kind: 'classlink', sourcedId: 'stu-1' }],
      } as never,
      'student',
      undefined
    );
    const retry = d.addToast.mock.calls[0]?.[2] as { onClick: () => void };
    retry.onClick();
    await vi.waitFor(() => expect(d.addToast).toHaveBeenCalledTimes(2));
  });
});
