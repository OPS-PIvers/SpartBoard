import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as firestore from 'firebase/firestore';
import {
  isSyncedQuizGroupParticipant,
  publishSyncedQuiz,
  SyncedGroupNotParticipantError,
  listSyncedVersions,
  restoreSyncedVersion,
} from './useSyncedQuizGroups';
import { VERSION_HISTORY_LIMIT } from '@/utils/syncedGroupVersions';
import type { SyncedQuizGroup, SyncedQuizVersionSnapshot } from '@/types';

vi.mock('firebase/firestore');
vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

interface FakeRef {
  path: string;
  id: string;
}

const store = new Map<string, Record<string, unknown>>();

const GROUP_ID = 'group-1';
const GROUP_PATH = `synced_quizzes/${GROUP_ID}`;
const VERSIONS_PREFIX = `${GROUP_PATH}/versions/`;
const UID = 'teacher-a';

function seedGroup(overrides: Partial<SyncedQuizGroup> = {}): void {
  const group: SyncedQuizGroup = {
    id: GROUP_ID,
    version: 1,
    title: 'Original Title',
    questions: [],
    participants: { [UID]: { joinedAt: 1000 } },
    createdAt: 1000,
    updatedAt: 1000,
    updatedBy: UID,
    ...overrides,
  };
  store.set(GROUP_PATH, group as unknown as Record<string, unknown>);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeSnap(path: string) {
  const data = store.get(path);
  return {
    exists: () => data !== undefined,
    data: () => data,
    ref: { path, id: path.split('/').pop() ?? '' },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  store.clear();

  const doc = firestore.doc as unknown as ReturnType<typeof vi.fn>;
  doc.mockImplementation((_db: unknown, ...segments: string[]) => {
    const path = segments.join('/');
    return { path, id: segments[segments.length - 1] };
  });

  const collection = firestore.collection as unknown as ReturnType<
    typeof vi.fn
  >;
  collection.mockImplementation((_db: unknown, ...segments: string[]) => {
    const path = segments.join('/');
    return { path, id: segments[segments.length - 1] };
  });

  const orderBy = firestore.orderBy as unknown as ReturnType<typeof vi.fn>;
  orderBy.mockImplementation((field: string, dir: 'asc' | 'desc' = 'asc') => ({
    field,
    dir,
  }));
  const query = firestore.query as unknown as ReturnType<typeof vi.fn>;
  query.mockImplementation(
    (collRef: FakeRef, order: { field: string; dir: 'asc' | 'desc' }) => ({
      collRef,
      order,
    })
  );

  const getDoc = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
  getDoc.mockImplementation((ref: FakeRef) =>
    Promise.resolve(makeSnap(ref.path))
  );

  const getDocs = firestore.getDocs as unknown as ReturnType<typeof vi.fn>;
  getDocs.mockImplementation(
    (q: {
      collRef: FakeRef;
      order: { field: string; dir: 'asc' | 'desc' };
    }) => {
      const prefix = `${q.collRef.path}/`;
      const docs = [...store.entries()]
        .filter(([path]) => path.startsWith(prefix))
        // Only direct children (no nested deeper paths).
        .filter(([path]) => !path.slice(prefix.length).includes('/'))
        .map(([path, data]) => ({
          id: path.split('/').pop() ?? '',
          ref: { path, id: path.split('/').pop() ?? '' },
          data: () => data,
          exists: () => true,
        }));
      const field = q.order.field;
      docs.sort((a, b) => {
        const av = (a.data() as Record<string, number>)[field] ?? 0;
        const bv = (b.data() as Record<string, number>)[field] ?? 0;
        return q.order.dir === 'desc' ? bv - av : av - bv;
      });
      return Promise.resolve({ docs });
    }
  );

  const setDoc = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
  setDoc.mockImplementation((ref: FakeRef, data: unknown) => {
    store.set(ref.path, data as Record<string, unknown>);
    return Promise.resolve();
  });

  const deleteDoc = firestore.deleteDoc as unknown as ReturnType<typeof vi.fn>;
  deleteDoc.mockImplementation((ref: FakeRef) => {
    store.delete(ref.path);
    return Promise.resolve();
  });

  const runTransaction = firestore.runTransaction as unknown as ReturnType<
    typeof vi.fn
  >;
  runTransaction.mockImplementation(
    (
      _db: unknown,
      updateFn: (tx: {
        get: (ref: FakeRef) => Promise<ReturnType<typeof makeSnap>>;
        update: (ref: FakeRef, data: Record<string, unknown>) => void;
      }) => Promise<unknown>
    ) => {
      const tx = {
        get: (ref: FakeRef) => Promise.resolve(makeSnap(ref.path)),
        update: (ref: FakeRef, data: Record<string, unknown>) => {
          const existing = store.get(ref.path) ?? {};
          store.set(ref.path, { ...existing, ...data });
        },
      };
      return updateFn(tx);
    }
  );
});

function canonicalGroup(): SyncedQuizGroup {
  return store.get(GROUP_PATH) as unknown as SyncedQuizGroup;
}

function versionDocs(): Array<{ id: string; snap: SyncedQuizVersionSnapshot }> {
  return [...store.entries()]
    .filter(([path]) => path.startsWith(VERSIONS_PREFIX))
    .map(([path, data]) => ({
      id: path.slice(VERSIONS_PREFIX.length),
      snap: data as unknown as SyncedQuizVersionSnapshot,
    }));
}

describe('publishSyncedQuiz target edits', () => {
  const tag = (id: string) => ({ id, kind: 'plc' as const, label: id });
  const question = (id: string, targets?: string[]) =>
    ({
      id,
      type: 'MC',
      text: id,
      ...(targets ? { targets: targets.map(tag) } : {}),
    }) as unknown as SyncedQuizGroup['questions'][number];
  const publish = async (
    before: SyncedQuizGroup['questions'],
    after: SyncedQuizGroup['questions']
  ) => {
    seedGroup({ questions: before });
    await publishSyncedQuiz(GROUP_ID, {
      title: 'T',
      questions: after,
      expectedVersion: 1,
      uid: UID,
    });
    return canonicalGroup().questions.map((q) => q.targetsEdited ?? false);
  };

  it('marks a question whose targets were added, swapped or cleared', async () => {
    expect(
      await publish(
        [question('a'), question('b', ['x']), question('c', ['x'])],
        [question('a', ['x']), question('b', ['y']), question('c')]
      )
    ).toEqual([true, true, true]);
  });

  it('leaves untouched and new questions unmarked', async () => {
    expect(
      await publish(
        [question('a'), question('b', ['x', 'y'])],
        [question('a'), question('b', ['y', 'x']), question('n', ['x'])]
      )
    ).toEqual([false, false, false]);
  });

  it('returns the marked questions to the saver', async () => {
    seedGroup({ questions: [question('a')] });
    const result = await publishSyncedQuiz(GROUP_ID, {
      title: 'T',
      questions: [question('a', ['x'])],
      expectedVersion: 1,
      uid: UID,
    });
    expect(result.questions).toEqual(canonicalGroup().questions);
  });

  it('keeps the mark through a later save', async () => {
    expect(
      await publish(
        [{ ...question('a'), targetsEdited: true }],
        [question('a')]
      )
    ).toEqual([true]);
  });
});

describe('publishSyncedQuiz — version snapshots', () => {
  it('writes a PRE-edit snapshot keyed by the base version and bumps canonical', async () => {
    seedGroup({ version: 1, title: 'Original Title' });

    const result = await publishSyncedQuiz(GROUP_ID, {
      title: 'Edited Title',
      questions: [],
      expectedVersion: 1,
      uid: UID,
    });
    await flush();

    expect(result.version).toBe(2);
    expect(canonicalGroup().version).toBe(2);
    expect(canonicalGroup().title).toBe('Edited Title');

    const snapshots = versionDocs();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].id).toBe('1');
    expect(snapshots[0].snap.version).toBe(1);
    expect(snapshots[0].snap.content.title).toBe('Original Title');
    expect(snapshots[0].snap.savedBy).toBe(UID);
    expect(typeof snapshots[0].snap.savedAt).toBe('number');
  });

  it('refuses a removed teacher before the version check, so their save goes standalone', async () => {
    seedGroup({ version: 5, participants: { other: { joinedAt: 1 } } });
    await expect(
      publishSyncedQuiz(GROUP_ID, {
        title: 'Edited',
        questions: [],
        expectedVersion: 1,
        uid: UID,
      })
    ).rejects.toBeInstanceOf(SyncedGroupNotParticipantError);
    expect(canonicalGroup().version).toBe(5);
  });

  it('prunes the versions subcollection to the newest VERSION_HISTORY_LIMIT', async () => {
    seedGroup({ version: 1, title: 'v1' });

    const PUBLISHES = VERSION_HISTORY_LIMIT + 3;
    for (let i = 0; i < PUBLISHES; i++) {
      const current = canonicalGroup().version;
      await publishSyncedQuiz(GROUP_ID, {
        title: `v${current + 1}`,
        questions: [],
        expectedVersion: current,
        uid: UID,
      });
      await flush();
    }

    const snapshots = versionDocs();
    expect(snapshots).toHaveLength(VERSION_HISTORY_LIMIT);

    const keptVersions = snapshots
      .map((s) => s.snap.version)
      .sort((a, b) => a - b);
    expect(keptVersions[0]).toBe(PUBLISHES - VERSION_HISTORY_LIMIT + 1);
    expect(keptVersions[keptVersions.length - 1]).toBe(PUBLISHES);
  });
});

describe('listSyncedVersions', () => {
  it('returns the version history newest-first', async () => {
    seedGroup({ version: 1, title: 'v1' });
    for (let i = 0; i < 3; i++) {
      const current = canonicalGroup().version;
      await publishSyncedQuiz(GROUP_ID, {
        title: `v${current + 1}`,
        questions: [],
        expectedVersion: current,
        uid: UID,
      });
      await flush();
    }

    const history = await listSyncedVersions(GROUP_ID);
    expect(history.map((h) => h.version)).toEqual([3, 2, 1]);
  });
});

describe('restoreSyncedVersion', () => {
  it('re-publishes a snapshot content bumping version', async () => {
    seedGroup({ version: 1, title: 'Original Title' });

    await publishSyncedQuiz(GROUP_ID, {
      title: 'Edited Title',
      questions: [],
      expectedVersion: 1,
      uid: UID,
    });
    await flush();
    expect(canonicalGroup().version).toBe(2);

    const restored = await restoreSyncedVersion(GROUP_ID, 1, UID);
    await flush();

    expect(restored.version).toBe(3);
    const canonical = canonicalGroup();
    expect(canonical.version).toBe(3);
    expect(canonical.title).toBe('Original Title');
    expect(canonical.updatedBy).toBe(UID);
  });

  it('throws when the requested snapshot does not exist', async () => {
    seedGroup({ version: 1 });
    await expect(restoreSyncedVersion(GROUP_ID, 99, UID)).rejects.toThrow(
      /snapshot not found/i
    );
  });
});

describe('isSyncedQuizGroupParticipant', () => {
  it('reports a participant, and a non-participant as false', async () => {
    seedGroup();
    expect(await isSyncedQuizGroupParticipant(GROUP_ID, UID)).toBe(true);
    expect(await isSyncedQuizGroupParticipant(GROUP_ID, 'teacher-z')).toBe(
      false
    );
  });

  it('treats a denied read as not a participant so a share falls back to a copy', async () => {
    const getDoc = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDoc.mockRejectedValueOnce(
      Object.assign(new Error('denied'), { code: 'permission-denied' })
    );
    expect(await isSyncedQuizGroupParticipant(GROUP_ID, UID)).toBe(false);
  });

  it('still throws other read errors', async () => {
    const getDoc = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDoc.mockRejectedValueOnce(
      Object.assign(new Error('offline'), { code: 'unavailable' })
    );
    await expect(isSyncedQuizGroupParticipant(GROUP_ID, UID)).rejects.toThrow(
      'offline'
    );
  });
});
