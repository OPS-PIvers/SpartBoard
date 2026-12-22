import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { User } from 'firebase/auth';
import { assignVideoActivity } from '@/components/widgets/VideoActivityWidget/videoActivityAssign';
import { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';
import type { Plc, VideoActivityData, VideoActivityMetadata } from '@/types';

vi.mock('@/config/firebase', () => ({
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
