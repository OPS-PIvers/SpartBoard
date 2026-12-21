import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: vi.fn(),
  storage: vi.fn(),
}));

vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));

import {
  handleActivityWallMediaUrl,
  storageDownloadUrl,
  type MediaBucket,
  type WallMediaCaller,
  type WallMediaDeps,
} from './activityWallMediaUrl';

type Doc = Record<string, unknown>;

const OWNER = 'owner-1';
const SESSION_ID = `${OWNER}_wall-1`;
const SESSION = `activity_wall_sessions/${SESSION_ID}`;
const ACCESS = `${SESSION}/boardAccess/boards`;
const SHARE = 'shared_boards/share-1';
const PENDING_ID = 'student-1__p1';
const APPROVED_ID = 'student-1__p2';
const mediaPath = (id: string) =>
  `activity_wall_media/${SESSION_ID}/${id}/photo.png`;
const STUDENT_EMAIL = '704522@orono.k12.mn.us';

function seed(over: Record<string, Doc | undefined> = {}): Record<string, Doc> {
  const docs: Record<string, Doc | undefined> = {
    [SESSION]: { layout: 'grid' },
    [ACCESS]: { boardShareIds: [`share-1/${OWNER}`] },
    [SHARE]: {
      originalAuthor: OWNER,
      intendedMode: 'collaborate',
      participants: {
        'co-1': { role: 'collaborator' },
        'member-1': { role: 'viewer' },
      },
    },
    [`${SESSION}/submissions/${PENDING_ID}`]: {
      status: 'pending',
      authorUid: 'student-1',
      storagePath: mediaPath(PENDING_ID),
    },
    [`${SESSION}/submissions/${APPROVED_ID}`]: {
      status: 'approved',
      authorUid: 'student-1',
      storagePath: mediaPath(APPROVED_ID),
    },
    ...over,
  };
  return Object.fromEntries(
    Object.entries(docs).filter((e): e is [string, Doc] => e[1] !== undefined)
  );
}

function makeDeps(
  docs: Record<string, Doc>,
  reads: string[] = []
): WallMediaDeps {
  return {
    readDoc: (path) => {
      reads.push(path);
      return Promise.resolve(docs[path] ?? null);
    },
    isStaff: (email) => Promise.resolve(email !== STUDENT_EMAIL),
    downloadUrl: (path) => Promise.resolve(`https://storage.test/${path}`),
  };
}

const caller = (
  uid: string,
  over: Partial<WallMediaCaller> = {}
): WallMediaCaller => ({
  uid,
  email: `${uid}@orono.k12.mn.us`,
  emailVerified: true,
  studentRole: false,
  anonymous: false,
  pinLogin: false,
  ...over,
});

const ask = (
  who: WallMediaCaller | null,
  submissionId: string,
  docs: Record<string, Doc> = seed()
) =>
  handleActivityWallMediaUrl(makeDeps(docs), who, {
    sessionId: SESSION_ID,
    submissionId,
  });

describe('handleActivityWallMediaUrl', () => {
  it('gives a co-moderator a pending post', async () => {
    await expect(ask(caller('co-1'), PENDING_ID)).resolves.toEqual({
      url: `https://storage.test/${mediaPath(PENDING_ID)}`,
    });
  });

  it('gives the board host a pending post', async () => {
    const docs = seed({
      [ACCESS]: { boardShareIds: ['share-1/host-1'] },
      [SHARE]: {
        originalAuthor: 'host-1',
        intendedMode: 'collaborate',
        participants: { [OWNER]: { role: 'collaborator' } },
      },
    });
    await expect(ask(caller('host-1'), PENDING_ID, docs)).resolves.toEqual({
      url: `https://storage.test/${mediaPath(PENDING_ID)}`,
    });
  });

  it('gives a plain member only approved posts', async () => {
    await expect(ask(caller('member-1'), APPROVED_ID)).resolves.toEqual({
      url: `https://storage.test/${mediaPath(APPROVED_ID)}`,
    });
    await expect(ask(caller('member-1'), PENDING_ID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('treats a collaborator on a View-Only share as a member', async () => {
    const docs = seed({
      [SHARE]: {
        originalAuthor: OWNER,
        intendedMode: 'view-only',
        participants: { 'co-1': { role: 'collaborator' } },
      },
    });
    await expect(ask(caller('co-1'), PENDING_ID, docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(ask(caller('co-1'), APPROVED_ID, docs)).resolves.toEqual({
      url: `https://storage.test/${mediaPath(APPROVED_ID)}`,
    });
  });

  it('refuses an outsider on pending and approved posts', async () => {
    for (const id of [PENDING_ID, APPROVED_ID]) {
      await expect(ask(caller('stranger-1'), id)).rejects.toMatchObject({
        code: 'permission-denied',
      });
    }
  });

  it('refuses a student on pending and approved posts', async () => {
    const students = [
      caller('student-2', { studentRole: true }),
      caller('student-2', { email: STUDENT_EMAIL }),
      caller('student-2', { anonymous: true, email: null }),
      caller('student-2', { pinLogin: true }),
    ];
    for (const who of students) {
      for (const id of [PENDING_ID, APPROVED_ID]) {
        await expect(ask(who, id)).rejects.toMatchObject({
          code: 'permission-denied',
        });
      }
    }
  });

  it('refuses a signed-out caller and an unverified email', async () => {
    await expect(ask(null, PENDING_ID)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    await expect(
      ask(caller('co-1', { emailVerified: false }), PENDING_ID)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      ask(caller('co-1', { email: 'co-1@gmail.com' }), PENDING_ID)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('refuses a share whose host does not match the listed entry', async () => {
    const docs = seed({
      [ACCESS]: { boardShareIds: ['share-1/someone-else'] },
    });
    await expect(ask(caller('co-1'), PENDING_ID, docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it("refuses a share another teacher's wall was never on", async () => {
    const docs = seed({
      [ACCESS]: { boardShareIds: ['share-1/host-1'] },
      [SHARE]: {
        originalAuthor: 'host-1',
        intendedMode: 'collaborate',
        participants: { 'co-1': { role: 'collaborator' } },
      },
    });
    await expect(ask(caller('co-1'), PENDING_ID, docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('refuses when more than three shares are listed', async () => {
    const docs = seed({
      [ACCESS]: {
        boardShareIds: [
          `share-1/${OWNER}`,
          `share-2/${OWNER}`,
          `share-3/${OWNER}`,
          `share-4/${OWNER}`,
        ],
      },
    });
    await expect(ask(caller('co-1'), PENDING_ID, docs)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('never serves a path outside the post', async () => {
    const docs = seed({
      [`${SESSION}/submissions/${PENDING_ID}`]: {
        status: 'pending',
        storagePath: 'quiz_response_media/qs-1/resp-1/a.webm',
      },
    });
    await expect(ask(caller('co-1'), PENDING_ID, docs)).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('rejects a malformed id', async () => {
    await expect(
      handleActivityWallMediaUrl(makeDeps(seed()), caller('co-1'), {
        sessionId: `${SESSION_ID}/../x`,
        submissionId: PENDING_ID,
      })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('answers permission-denied for a missing post to an outsider', async () => {
    await expect(ask(caller('stranger-1'), 'nobody__p9')).rejects.toMatchObject(
      { code: 'permission-denied' }
    );
    await expect(ask(caller('member-1'), 'nobody__p9')).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('answers not-found for a missing post to the owner', async () => {
    await expect(ask(caller(OWNER), 'nobody__p9')).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  it('fails closed on a legacy post with no storagePath', async () => {
    const docs = seed({
      [`${SESSION}/submissions/${APPROVED_ID}`]: {
        status: 'approved',
        content: 'https://example.com/legacy.png',
      },
    });
    await expect(ask(caller('co-1'), APPROVED_ID, docs)).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(
      ask(caller('stranger-1'), APPROVED_ID, docs)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('reads the board list and each share once', async () => {
    const reads: string[] = [];
    await handleActivityWallMediaUrl(
      makeDeps(seed(), reads),
      caller('member-1'),
      { sessionId: SESSION_ID, submissionId: APPROVED_ID }
    );
    expect(reads.filter((path) => path === ACCESS)).toHaveLength(1);
    expect(reads.filter((path) => path === SHARE)).toHaveLength(1);
  });

  it('takes the strongest role across listed shares', async () => {
    const docs = seed({
      [ACCESS]: { boardShareIds: [`share-1/${OWNER}`, `share-2/${OWNER}`] },
      'shared_boards/share-2': {
        originalAuthor: OWNER,
        intendedMode: 'collaborate',
        participants: { 'member-1': { role: 'collaborator' } },
      },
    });
    await expect(ask(caller('member-1'), PENDING_ID, docs)).resolves.toEqual({
      url: `https://storage.test/${mediaPath(PENDING_ID)}`,
    });
  });
});

describe('storageDownloadUrl', () => {
  const makeBucket = (exists: boolean, metadata: unknown) => {
    const setMetadata = vi.fn(() => Promise.resolve());
    const bucket: MediaBucket = {
      name: 'demo.appspot.com',
      file: () => ({
        exists: () => Promise.resolve([exists]),
        getMetadata: () => Promise.resolve([{ metadata }]),
        setMetadata,
      }),
    };
    return { bucket, setMetadata };
  };
  const path = `activity_wall_media/${SESSION_ID}/${PENDING_ID}/my photo.png`;
  const encoded = encodeURIComponent(path);

  it('answers not-found for a missing object', async () => {
    const { bucket, setMetadata } = makeBucket(false, {});
    await expect(storageDownloadUrl(bucket, path)).rejects.toMatchObject({
      code: 'not-found',
    });
    expect(setMetadata).not.toHaveBeenCalled();
  });

  it('reuses the first existing token', async () => {
    const { bucket, setMetadata } = makeBucket(true, {
      firebaseStorageDownloadTokens: 'tok-1,tok-2',
    });
    await expect(storageDownloadUrl(bucket, path)).resolves.toBe(
      `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/${encoded}?alt=media&token=tok-1`
    );
    expect(setMetadata).not.toHaveBeenCalled();
  });

  it('mints a token when the object has none', async () => {
    const { bucket, setMetadata } = makeBucket(true, undefined);
    await expect(
      storageDownloadUrl(bucket, path, () => 'new-token')
    ).resolves.toBe(
      `https://firebasestorage.googleapis.com/v0/b/demo.appspot.com/o/${encoded}?alt=media&token=new-token`
    );
    expect(setMetadata).toHaveBeenCalledWith({
      metadata: { firebaseStorageDownloadTokens: 'new-token' },
    });
  });

  it('encodes slashes and spaces in the object path', async () => {
    const { bucket } = makeBucket(true, {
      firebaseStorageDownloadTokens: 'tok-1',
    });
    const url = await storageDownloadUrl(bucket, path);
    expect(url).toContain(
      `/o/activity_wall_media%2F${SESSION_ID}%2F${PENDING_ID}%2Fmy%20photo.png?`
    );
  });
});
