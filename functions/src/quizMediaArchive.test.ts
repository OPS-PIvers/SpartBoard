// Unit tests for the quiz media Drive archival core (Brief 3.3).
//
// `archiveQuizArtifactCore` takes an injectable `ArchiveDeps`, so Storage,
// ffmpeg, Drive and the name resolver are all stubs here; only the decision
// logic the brief specifies is under test.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(() => ({ getUser: vi.fn() })),
  storage: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => ({ __delete: true }) },
    FieldPath: { documentId: () => '__name__' },
  }),
}));

vi.mock('firebase-functions/v2/https', () => {
  class FakeHttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  }
  return {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: FakeHttpsError,
  };
});

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `secret:${name}` }),
}));

const ffmpegState = vi.hoisted((): { path: string | null } => ({
  path: '/usr/bin/ffmpeg',
}));
vi.mock('ffmpeg-static', () => ({
  get default() {
    return ffmpegState.path;
  },
}));
vi.mock('fluent-ffmpeg', () => ({
  default: Object.assign(vi.fn(), { setFfmpegPath: vi.fn() }),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./googleOAuth', () => ({
  refreshGoogleAccessTokenForUid: vi.fn(),
}));
vi.mock('./studentAssignmentTargets', () => ({
  loadTargetDirectory: vi.fn(),
  uidForRef: (ref: { kind: string; sourcedId?: string; email?: string }) =>
    ref.kind === 'classlink' ? `uid:${ref.sourcedId}` : `uid:test:${ref.email}`,
}));
vi.mock('./classlinkShared', () => ({
  ALLOWED_ORIGINS: [],
  normalizeEmailDomain: (email: string) => `@${email.split('@')[1]}`,
  resolveOrgIdForDomain: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('./secrets', () => {
  const secret = (name: string) => ({ value: () => `secret:${name}` });
  return {
    CLASSLINK_CLIENT_ID: secret('cid'),
    CLASSLINK_CLIENT_SECRET: secret('csecret'),
    CLASSLINK_TENANT_URL: secret('tenant'),
    STUDENT_PSEUDONYM_HMAC_SECRET: secret('hmac'),
    GOOGLE_OAUTH_CLIENT_ID: secret('gid'),
  };
});

import {
  archiveQuizArtifactCore,
  isQuizMediaResponseGranted,
  isQuizWhiteboardResponseGranted,
  isGlobalFeatureGranted,
  isLostArchiveError,
  buildArchiveFileName,
  computeHasStuckArchive,
  countCommittedTakes,
  exceedsTakeLimit,
  hasQuizMediaStoragePrefix,
  hasPaperCropStoragePrefix,
  isNeedsConsentError,
  parseRefKey,
  questionLabelFor,
  takeNumberFor,
  resolveFailedArchiveStatus,
  retryStorageCleanup,
  transcodeBufferToM4a,
  MAX_ARCHIVE_ATTEMPTS,
  RECORDING_DRIVE_HOLD_MS,
  noDriveArchiveNotice,
  parseArchiveRequest,
  AudioTooLongError,
  STUCK_ARCHIVE_AGE_MS,
  type ArchiveDeps,
} from './quizMediaArchive';
import { resolveOrgIdForDomain } from './classlinkShared';
import { HttpsError } from 'firebase-functions/v2/https';

const SESSION_ID = 'sess-1';
const RESPONSE_KEY = 'resp-1';
const STUDENT_UID = 'student-1';
const TEACHER_UID = 'teacher-1';
const QUESTION_ID = 'q1';
const ARTIFACT_ID = 'art-1';
const PIN_RESPONSE_KEY = 'pin-3-481920';
const GOOD_PATH = `quiz_response_media/${SESSION_ID}/${RESPONSE_KEY}/${ARTIFACT_ID}.webm`;
const LEGACY_PATH = `quiz_response_media/${SESSION_ID}/${STUDENT_UID}/${ARTIFACT_ID}.webm`;

interface SeedOptions {
  session?: Record<string, unknown>;
  response?: Record<string, unknown>;
  paperPrivate?: Record<string, Record<string, unknown>>;
}

type Bag = Record<string, unknown>;

const isDelete = (v: unknown) =>
  typeof v === 'object' && v !== null && '__delete' in (v as Bag);

/** Firestore `set(..., {merge: true})` semantics, including map-field merging. */
function mergeInto(target: Bag, patch: Bag): Bag {
  for (const [key, value] of Object.entries(patch)) {
    if (isDelete(value)) {
      delete target[key];
    } else if (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    ) {
      const existing = target[key];
      target[key] = mergeInto(
        typeof existing === 'object' && existing !== null
          ? { ...(existing as Bag) }
          : {},
        value as Bag
      );
    } else {
      target[key] = value;
    }
  }
  return target;
}

function makeStubDb(seed: SeedOptions) {
  const writes: Record<string, unknown>[] = [];
  const session = seed.session ?? null;
  const response: Bag | null = seed.response ? { ...seed.response } : null;
  const responseRef = {
    get: () =>
      Promise.resolve({
        exists: response !== null,
        data: () => response ?? undefined,
      }),
    set: (data: Record<string, unknown>) => {
      writes.push(data);
      if (response) mergeInto(response, data);
      return Promise.resolve();
    },
    collection: (name: string) => {
      if (name !== 'paperPrivate') {
        throw new Error(`Unexpected subcollection ${name}`);
      }
      return {
        doc: (id: string) => ({
          get: () =>
            Promise.resolve({
              exists: !!seed.paperPrivate?.[id],
              data: () => seed.paperPrivate?.[id],
            }),
        }),
      };
    },
  };
  const sessionRef = {
    get: () =>
      Promise.resolve({
        exists: session !== null,
        data: () => session ?? undefined,
      }),
    collection: () => ({ doc: () => responseRef }),
  };
  // Transactions serialize, so a concurrent sibling sees the first claim.
  let chain: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (name: string) => {
      if (name !== 'quiz_sessions') {
        throw new Error(`Unexpected collection ${name}`);
      }
      return { doc: () => sessionRef };
    },
    runTransaction: <T>(
      fn: (tx: {
        get: (ref: typeof responseRef) => Promise<unknown>;
        set: (ref: typeof responseRef, data: Bag) => void;
      }) => Promise<T>
    ): Promise<T> => {
      const next = chain.then(() =>
        fn({
          get: (ref) => ref.get(),
          set: (ref, data) => {
            void ref.set(data);
          },
        })
      );
      chain = next.catch(() => undefined);
      return next;
    },
  };
  return { db, writes, response };
}

function makeDeps(
  db: unknown,
  overrides: Partial<ArchiveDeps> = {}
): ArchiveDeps {
  return {
    db: db as ArchiveDeps['db'],
    statObject: vi.fn(() =>
      Promise.resolve({ size: 1024, contentType: 'audio/webm' })
    ),
    downloadObject: vi.fn(() => Promise.resolve(Buffer.from('source'))),
    deleteObject: vi.fn(() => Promise.resolve()),
    transcodeToM4a: vi.fn(() => Promise.resolve(Buffer.from('m4a'))),
    getAccessToken: vi.fn(() => Promise.resolve('token')),
    uploadToDrive: vi.fn(() => Promise.resolve({ id: 'drive-1' })),
    deleteDriveFile: vi.fn(() => Promise.resolve()),
    resolveStudentName: vi.fn(() =>
      Promise.resolve({ givenName: 'Ava', familyName: 'Nguyen' })
    ),
    isFeatureGranted: vi.fn(() => Promise.resolve(true)),
    isWhiteboardGranted: vi.fn(() => Promise.resolve(true)),
    now: () => 1_700_000_000_000,
    ...overrides,
  };
}

function baseSeed(overrides: SeedOptions = {}): SeedOptions {
  return {
    session: {
      teacherUid: TEACHER_UID,
      quizTitle: 'Unit 3 Speaking',
      publicQuestions: [{ id: QUESTION_ID }],
      ...(overrides.session ?? {}),
    },
    response: {
      studentUid: STUDENT_UID,
      answers: [
        {
          questionId: QUESTION_ID,
          artifacts: [
            {
              id: ARTIFACT_ID,
              kind: 'audio',
              storagePath: GOOD_PATH,
              uploadState: 'pending',
            },
          ],
        },
      ],
      ...(overrides.response ?? {}),
    },
  };
}

function call(deps: ArchiveDeps, responseKey: string = RESPONSE_KEY) {
  return archiveQuizArtifactCore(
    {
      sessionId: SESSION_ID,
      responseKey,
      questionId: QUESTION_ID,
      artifactId: ARTIFACT_ID,
      callerUid: STUDENT_UID,
    },
    deps
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('parseArchiveRequest', () => {
  const req = (artifactId: string) => ({
    sessionId: 's1',
    responseKey: 'r1',
    questionId: 'q1',
    artifactId,
  });
  it.each(['__reserved__', 'x'.repeat(1600), 'a/b'])(
    'rejects an artifactId Firestore cannot use as a map key',
    (artifactId) => {
      expect(() => parseArchiveRequest(req(artifactId))).toThrow(
        expect.objectContaining({ code: 'invalid-argument' })
      );
    }
  );
  it.each([crypto.randomUUID(), 'hw_scan-1_q-1', 'pg_scan1_2'])(
    'accepts a stored artifact id',
    (artifactId) => {
      expect(parseArchiveRequest(req(artifactId)).artifactId).toBe(artifactId);
    }
  );
});

describe('pure helpers', () => {
  it('accepts only paths under this response prefix', () => {
    expect(
      hasQuizMediaStoragePrefix(
        GOOD_PATH,
        SESSION_ID,
        RESPONSE_KEY,
        STUDENT_UID
      )
    ).toBe(true);
    expect(
      hasQuizMediaStoragePrefix(
        `quiz_response_media/${SESSION_ID}/other-response/x.webm`,
        SESSION_ID,
        RESPONSE_KEY,
        STUDENT_UID
      )
    ).toBe(false);
    expect(
      hasQuizMediaStoragePrefix(
        `quiz_response_media/${SESSION_ID}/${RESPONSE_KEY}/nested/x.webm`,
        SESSION_ID,
        RESPONSE_KEY,
        STUDENT_UID
      )
    ).toBe(false);
  });

  it('still accepts the legacy studentUid segment for stored objects', () => {
    expect(
      hasQuizMediaStoragePrefix(
        LEGACY_PATH,
        SESSION_ID,
        RESPONSE_KEY,
        STUDENT_UID
      )
    ).toBe(true);
    // Without the legacy segment the uid-keyed path is outside the response.
    expect(
      hasQuizMediaStoragePrefix(LEGACY_PATH, SESSION_ID, RESPONSE_KEY)
    ).toBe(false);
    expect(hasQuizMediaStoragePrefix(GOOD_PATH, SESSION_ID, '', '')).toBe(
      false
    );
  });

  it('treats an absent takeLimit as unlimited', () => {
    expect(exceedsTakeLimit(99, null)).toBe(false);
    expect(exceedsTakeLimit(99, undefined)).toBe(false);
    expect(exceedsTakeLimit(1, 2)).toBe(false);
    expect(exceedsTakeLimit(2, 2)).toBe(true);
  });

  it('counts committed sibling takes, excluding the one being archived', () => {
    const answers = [
      {
        questionId: QUESTION_ID,
        artifacts: [{ id: 'old-1', uploadState: 'uploaded' }],
      },
      {
        questionId: QUESTION_ID,
        artifacts: [{ id: 'old-2', uploadState: 'failed' }],
      },
      {
        questionId: QUESTION_ID,
        artifacts: [{ id: ARTIFACT_ID, uploadState: 'pending' }],
      },
      {
        questionId: 'other',
        artifacts: [{ id: 'x', uploadState: 'uploaded' }],
      },
    ];
    expect(countCommittedTakes(answers, QUESTION_ID, ARTIFACT_ID)).toBe(1);
  });

  it('counts a multi-file take once and never counts the take being archived', () => {
    const answers = [
      {
        questionId: QUESTION_ID,
        artifacts: [
          { id: 'a1', kind: 'audio', uploadState: 'uploaded' },
          {
            id: 'p1',
            kind: 'whiteboard',
            part: 'picture',
            uploadState: 'uploaded',
          },
          {
            id: 'l1',
            kind: 'whiteboard',
            part: 'log',
            uploadState: 'uploaded',
          },
        ],
      },
      {
        questionId: QUESTION_ID,
        artifacts: [
          { id: 'a2', kind: 'audio', uploadState: 'pending' },
          {
            id: 'p2',
            kind: 'whiteboard',
            part: 'picture',
            uploadState: 'pending',
          },
        ],
      },
    ];
    expect(countCommittedTakes(answers, QUESTION_ID, 'p2')).toBe(1);
    expect(countCommittedTakes(answers, QUESTION_ID, 'a2')).toBe(1);
    expect(countCommittedTakes(answers, QUESTION_ID, 'l1')).toBe(1);
  });

  it('names the Drive file with the real name and question position', () => {
    expect(
      buildArchiveFileName(
        { givenName: 'Ava', familyName: 'Nguyen' },
        'Pin1234',
        'Q3'
      )
    ).toBe('Nguyen_Ava__Q3.m4a');
    expect(buildArchiveFileName(null, 'Pin1234', 'Q1')).toBe('Pin1234__Q1.m4a');
    expect(buildArchiveFileName(null, 'Pin1234', 'Q1', '.m4a', 3)).toBe(
      'Pin1234__Q1_take3.m4a'
    );
  });

  it('numbers a take by its stored takeIndex, else its position', () => {
    const answers = [
      { questionId: 'other', takeIndex: 7, artifacts: [{ id: 'o' }] },
      { questionId: QUESTION_ID, takeIndex: 1, artifacts: [{ id: 'a' }] },
      { questionId: QUESTION_ID, takeIndex: 4, artifacts: [{ id: 'b' }] },
      { questionId: QUESTION_ID, artifacts: [{ id: 'c' }] },
      { questionId: QUESTION_ID, takeIndex: 1.5, artifacts: [{ id: 'd' }] },
      { questionId: QUESTION_ID, takeIndex: 1e9, artifacts: [{ id: 'e' }] },
    ];
    expect(takeNumberFor(answers, QUESTION_ID, 'a')).toBe(1);
    expect(takeNumberFor(answers, QUESTION_ID, 'b')).toBe(4);
    expect(takeNumberFor(answers, QUESTION_ID, 'c')).toBe(3);
    expect(takeNumberFor(answers, QUESTION_ID, 'd')).toBe(4);
    expect(takeNumberFor(answers, QUESTION_ID, 'e')).toBe(5);
    expect(takeNumberFor(answers, QUESTION_ID, 'missing')).toBe(1);
  });

  it('labels a question by its 1-based position', () => {
    expect(questionLabelFor([{ id: 'a' }, { id: 'b' }], 'b')).toBe('Q2');
    expect(questionLabelFor([], 'zz')).toBe('Qzz');
  });

  it('flags the response as stuck only while an entry needs the sweep', () => {
    expect(computeHasStuckArchive({ a: { archiveStatus: 'archived' } })).toBe(
      false
    );
    expect(
      computeHasStuckArchive({
        a: { archiveStatus: 'archived' },
        b: { archiveStatus: 'failed' },
      })
    ).toBe(true);
  });

  it('round-trips ref keys', () => {
    expect(parseRefKey('classlink:abc')).toEqual({
      kind: 'classlink',
      sourcedId: 'abc',
    });
    expect(parseRefKey('test:kid@school.edu')).toEqual({
      kind: 'test',
      email: 'kid@school.edu',
    });
    expect(parseRefKey('nonsense')).toBeNull();
  });
});

describe('archiveQuizArtifactCore', () => {
  it('archives to Drive, marks archived and deletes the Storage object', async () => {
    const { db, writes } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    const result = await call(deps);

    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      expect.anything(),
      'audio/mp4',
      'Nguyen_Ava__Q1_take1.m4a',
      'Quiz Responses/Unit 3 Speaking'
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);

    const syncing = writes[0].artifactArchive as Record<
      string,
      { archiveStatus: string }
    >;
    expect(syncing[ARTIFACT_ID].archiveStatus).toBe('syncing');
    expect(writes[0].hasStuckArchive).toBe(true);
    const archived = writes[1].artifactArchive as Record<
      string,
      { archiveStatus: string; driveFileId: string }
    >;
    expect(archived[ARTIFACT_ID]).toMatchObject({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(writes[1].hasStuckArchive).toBe(false);
  });

  it('archives a PIN joiner take keyed by response key, not auth uid', async () => {
    const pinPath = `quiz_response_media/${SESSION_ID}/${PIN_RESPONSE_KEY}/${ARTIFACT_ID}.webm`;
    const { db } = makeStubDb(
      baseSeed({
        response: {
          answers: [
            {
              questionId: QUESTION_ID,
              artifacts: [
                {
                  id: ARTIFACT_ID,
                  kind: 'audio',
                  storagePath: pinPath,
                  uploadState: 'pending',
                },
              ],
            },
          ],
        },
      })
    );
    const deps = makeDeps(db);

    await expect(call(deps, PIN_RESPONSE_KEY)).resolves.toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.downloadObject).toHaveBeenCalledWith(pinPath);
    expect(deps.deleteObject).toHaveBeenCalledWith(pinPath);
  });

  it('still archives an object stored under the legacy uid segment', async () => {
    const { db } = makeStubDb(
      baseSeed({
        response: {
          answers: [
            {
              questionId: QUESTION_ID,
              artifacts: [
                {
                  id: ARTIFACT_ID,
                  kind: 'audio',
                  storagePath: LEGACY_PATH,
                  uploadState: 'pending',
                },
              ],
            },
          ],
        },
      })
    );
    const deps = makeDeps(db);

    await expect(call(deps, PIN_RESPONSE_KEY)).resolves.toMatchObject({
      archiveStatus: 'archived',
    });
    expect(deps.deleteObject).toHaveBeenCalledWith(LEGACY_PATH);
  });

  it('rejects a take stored under another response key', async () => {
    const { db } = makeStubDb(
      baseSeed({
        response: {
          answers: [
            {
              questionId: QUESTION_ID,
              artifacts: [
                {
                  id: ARTIFACT_ID,
                  kind: 'audio',
                  storagePath: `quiz_response_media/${SESSION_ID}/pin-9-000000/${ARTIFACT_ID}.webm`,
                  uploadState: 'pending',
                },
              ],
            },
          ],
        },
      })
    );
    const deps = makeDeps(db);

    await expect(call(deps, PIN_RESPONSE_KEY)).rejects.toThrow(
      /outside this response/
    );
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('never calls a public-sharing step on the Drive file', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    await call(deps);
    expect(Object.keys(deps)).not.toContain('makeDriveFilePublic');
  });

  it('rejects a forged storagePath before any Drive write', async () => {
    const seed = baseSeed();
    (
      seed.response as { answers: { artifacts: { storagePath: string }[] }[] }
    ).answers[0].artifacts[0].storagePath =
      'quiz_response_media/sess-1/someone-else/art-1.webm';
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    await expect(call(deps)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.downloadObject).not.toHaveBeenCalled();
  });

  it('rejects when the take limit is already met', async () => {
    const seed = baseSeed();
    (seed.response as { answers: unknown[] }).answers = [
      {
        questionId: QUESTION_ID,
        artifacts: [{ id: 'old-1', uploadState: 'uploaded' }],
      },
      ...(seed.response as { answers: unknown[] }).answers,
    ];
    (seed.session as { publicQuestions: unknown[] }).publicQuestions = [
      { id: QUESTION_ID, recording: { takeLimit: 1 } },
    ];
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    await expect(call(deps)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('rejects an oversized Storage object before downloading it', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({ size: 20 * 1024 * 1024, contentType: 'audio/webm' })
      ),
    });
    await expect(call(deps)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(deps.downloadObject).not.toHaveBeenCalled();
  });

  it('rejects a missing Storage object', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      statObject: vi.fn(() => Promise.resolve(null)),
    });
    await expect(call(deps)).rejects.toMatchObject({ code: 'not-found' });
  });

  it('records archiveStatus failed with a message when the transcode fails', async () => {
    const { db, writes } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      transcodeToM4a: vi.fn(() => Promise.reject(new Error('ffmpeg exited 1'))),
    });
    await expect(call(deps)).rejects.toMatchObject({ code: 'internal' });
    const failed = writes[writes.length - 1].artifactArchive as Record<
      string,
      { archiveStatus: string; archiveError: string }
    >;
    expect(failed[ARTIFACT_ID]).toMatchObject({
      archiveStatus: 'failed',
      archiveError: 'ffmpeg exited 1',
    });
    expect(writes[writes.length - 1].hasStuckArchive).toBe(true);
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('fails closed when the feature permission record is missing', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      isFeatureGranted: vi.fn(() => Promise.resolve(false)),
    });
    await expect(call(deps)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('rejects a caller who does not own the response', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    await expect(
      archiveQuizArtifactCore(
        {
          sessionId: SESSION_ID,
          responseKey: RESPONSE_KEY,
          questionId: QUESTION_ID,
          artifactId: ARTIFACT_ID,
          callerUid: 'someone-else',
        },
        deps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('is idempotent once the artifact is already archived', async () => {
    const seed = baseSeed();
    (seed.response as Record<string, unknown>).artifactArchive = {
      [ARTIFACT_ID]: { archiveStatus: 'archived', driveFileId: 'drive-old' },
    };
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result.driveFileId).toBe('drive-old');
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('keeps archived durable when the Storage delete fails, and never re-uploads', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      deleteObject: vi.fn(() => Promise.reject(new Error('storage 503'))),
    });

    const first = await call(deps);
    expect(first).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry).toMatchObject({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
      storageCleanupPending: true,
    });
    expect(response?.hasStuckArchive).toBe(true);

    const second = await call(deps);
    expect(second).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.uploadToDrive).toHaveBeenCalledTimes(1);
    expect(
      (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
        .driveFileId
    ).toBe('drive-1');
  });

  it('persists driveFileId when the terminal write fails, and never re-uploads', async () => {
    const { db, response } = makeStubDb(baseSeed());
    let transactions = 0;
    const flakyDb = {
      collection: db.collection,
      runTransaction: (fn: Parameters<typeof db.runTransaction>[0]) => {
        transactions++;
        // 1 = claim, 2 = the terminal 'archived' write.
        if (transactions === 2) {
          return Promise.reject(new Error('aborted; transaction conflict'));
        }
        return db.runTransaction(fn);
      },
    };
    const deps = makeDeps(flakyDb);

    await expect(call(deps)).rejects.toMatchObject({ code: 'internal' });
    const failed = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(failed).toMatchObject({
      archiveStatus: 'failed',
      driveFileId: 'drive-1',
      sourcePath: expect.stringMatching(/\S/) as unknown,
      lastAttemptAt: 1_700_000_000_000,
    });

    const second = await call(deps);
    expect(second).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.uploadToDrive).toHaveBeenCalledTimes(1);
    expect(deps.downloadObject).toHaveBeenCalledTimes(1);
    expect(response?.hasStuckArchive).toBe(false);
  });

  it('uploads once when two invocations race the same artifact', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    const results = await Promise.all([call(deps), call(deps)]);
    expect(deps.uploadToDrive).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.archiveStatus).sort()).toEqual([
      'archived',
      'syncing',
    ]);
  });

  it('recomputes hasStuckArchive from the live map when siblings finish out of order', async () => {
    const seed = baseSeed();
    (seed.response as { answers: unknown[] }).answers = [
      {
        questionId: QUESTION_ID,
        artifacts: [
          {
            id: ARTIFACT_ID,
            kind: 'audio',
            storagePath: GOOD_PATH,
            uploadState: 'pending',
          },
        ],
      },
      {
        questionId: 'q2',
        artifacts: [
          {
            id: 'art-2',
            kind: 'audio',
            storagePath: `quiz_response_media/${SESSION_ID}/${STUDENT_UID}/art-2.webm`,
            uploadState: 'pending',
          },
        ],
      },
    ];
    (seed.session as { publicQuestions: unknown[] }).publicQuestions = [
      { id: QUESTION_ID },
      { id: 'q2' },
    ];
    const { db, response } = makeStubDb(seed);
    let releaseSlowUpload: () => void = () => undefined;
    const slowUpload = new Promise<void>((resolve) => {
      releaseSlowUpload = resolve;
    });
    const deps = makeDeps(db, {
      downloadObject: vi.fn((storagePath: string) =>
        Promise.resolve(Buffer.from(storagePath))
      ),
      transcodeToM4a: vi.fn((buf: Buffer) =>
        buf.toString().includes('art-2')
          ? Promise.reject(new Error('ffmpeg exited 1'))
          : Promise.resolve(Buffer.from('m4a'))
      ),
      uploadToDrive: vi.fn(async () => {
        await slowUpload;
        return { id: 'drive-1' };
      }),
    });

    const slow = call(deps);
    const fast = archiveQuizArtifactCore(
      {
        sessionId: SESSION_ID,
        responseKey: RESPONSE_KEY,
        questionId: 'q2',
        artifactId: 'art-2',
        callerUid: STUDENT_UID,
      },
      deps
    );
    await expect(fast).rejects.toMatchObject({ code: 'internal' });
    releaseSlowUpload();
    await expect(slow).resolves.toMatchObject({ archiveStatus: 'archived' });

    const archive = response?.artifactArchive as Record<string, Bag>;
    expect(archive[ARTIFACT_ID].archiveStatus).toBe('archived');
    expect(archive['art-2'].archiveStatus).toBe('failed');
    expect(response?.hasStuckArchive).toBe(true);
  });

  it('keeps archiveStartedAt and stamps lastAttemptAt on failure', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      transcodeToM4a: vi.fn(() => Promise.reject(new Error('ffmpeg exited 1'))),
    });
    await expect(call(deps)).rejects.toMatchObject({ code: 'internal' });
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry.archiveStartedAt).toBe(1_700_000_000_000);
    expect(entry.lastAttemptAt).toBe(1_700_000_000_000);
  });

  it('names a later take by its take number', async () => {
    const seed = baseSeed();
    const answers = (seed.response as { answers: Bag[] }).answers;
    answers[0].takeIndex = 2;
    answers.unshift({
      questionId: QUESTION_ID,
      takeIndex: 1,
      artifacts: [{ id: 'old-1', uploadState: 'uploaded' }],
    });
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    await call(deps);
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      expect.anything(),
      'audio/mp4',
      'Nguyen_Ava__Q1_take2.m4a',
      'Quiz Responses/Unit 3 Speaking'
    );
  });

  it('files a title that sanitizes to empty under Untitled Quiz', async () => {
    const seed = baseSeed();
    (seed.session as Record<string, unknown>).quizTitle = '...';
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    await call(deps);
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      expect.anything(),
      'audio/mp4',
      'Nguyen_Ava__Q1_take1.m4a',
      'Quiz Responses/Untitled Quiz'
    );
  });

  it('falls back to the PIN label when no real name resolves', async () => {
    const seed = baseSeed();
    (seed.response as Record<string, unknown>).pin = '4821';
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db, {
      resolveStudentName: vi.fn(() => Promise.resolve(null)),
    });
    await call(deps);
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      expect.anything(),
      'audio/mp4',
      'Pin4821__Q1_take1.m4a',
      'Quiz Responses/Unit 3 Speaking'
    );
  });
});

describe('a compliance delete that lands mid-archive', () => {
  it('honours the tombstone and destroys the copy it just uploaded', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        // The org-admin delete tombstones the entry while Drive is uploading.
        (response as Bag).artifactArchive = {
          [ARTIFACT_ID]: {
            archiveStatus: 'deleted',
            deletedAt: 1,
            deletedBy: 'admin-uid',
          },
        };
        return Promise.resolve({ id: 'drive-late' });
      }),
    });
    const result = await call(deps);
    expect(result.archiveStatus).toBe('deleted');
    expect(result.driveFileId).toBeUndefined();
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-late');
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry.archiveStatus).toBe('deleted');
    expect(entry.driveFileId).toBeUndefined();
    expect(entry.deletedBy).toBe('admin-uid');
  });

  it('records the losing upload on the tombstone before discarding it', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const seen: unknown[] = [];
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        (response as Bag).artifactArchive = {
          [ARTIFACT_ID]: { archiveStatus: 'deleted', deletedAt: 1 },
        };
        return Promise.resolve({ id: 'drive-late' });
      }),
      deleteDriveFile: vi.fn(() => {
        const entry = (response?.artifactArchive as Record<string, Bag>)[
          ARTIFACT_ID
        ];
        seen.push(entry.orphanedDriveFileId);
        return Promise.reject(new Error('drive down'));
      }),
    });
    const result = await call(deps);
    expect(result.archiveStatus).toBe('deleted');
    // Tracked before the delete was attempted, and still tracked after it failed.
    expect(seen).toEqual(['drive-late']);
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry.archiveStatus).toBe('deleted');
    expect(entry.orphanedDriveFileId).toBe('drive-late');
    expect(response?.hasStuckArchive).toBe(true);
  });

  it('clears the orphan marker once the discard succeeds', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        (response as Bag).artifactArchive = {
          [ARTIFACT_ID]: { archiveStatus: 'deleted', deletedAt: 1 },
        };
        return Promise.resolve({ id: 'drive-late' });
      }),
    });
    await call(deps);
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry.orphanedDriveFileId).toBeUndefined();
    expect(entry.storageCleanupPending).toBeUndefined();
    expect(response?.hasStuckArchive).toBe(false);
  });

  it('leaves storageCleanupPending when the transit delete fails', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        (response as Bag).artifactArchive = {
          [ARTIFACT_ID]: { archiveStatus: 'deleted', deletedAt: 1 },
        };
        return Promise.resolve({ id: 'drive-late' });
      }),
      deleteObject: vi.fn(() => Promise.reject(new Error('storage down'))),
    });
    await call(deps);
    const entry = (response?.artifactArchive as Record<string, Bag>)[
      ARTIFACT_ID
    ];
    expect(entry.orphanedDriveFileId).toBeUndefined();
    expect(entry.storageCleanupPending).toBe(true);
    expect(response?.hasStuckArchive).toBe(true);
  });

  it('refuses to re-archive an entry that is already tombstoned', async () => {
    const seed = baseSeed();
    (seed.response as Bag).artifactArchive = {
      [ARTIFACT_ID]: { archiveStatus: 'delete-failed' },
    };
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result.archiveStatus).toBe('deleted');
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });
});

describe('retryStorageCleanup', () => {
  function seedPending(storagePath: string): SeedOptions {
    const seed = baseSeed();
    (
      seed.response as { answers: { artifacts: Bag[] }[] }
    ).answers[0].artifacts[0].storagePath = storagePath;
    (seed.response as Bag).artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'archived',
        driveFileId: 'drive-1',
        storageCleanupPending: true,
      },
    };
    (seed.response as Bag).hasStuckArchive = true;
    return seed;
  }

  const input = {
    sessionId: SESSION_ID,
    responseKey: RESPONSE_KEY,
    questionId: QUESTION_ID,
    artifactId: ARTIFACT_ID,
  };

  it('clears the flag only after the object is actually deleted', async () => {
    const { db, response } = makeStubDb(seedPending(GOOD_PATH));
    const deps = makeDeps(db);
    await retryStorageCleanup(input, deps);
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(
      (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
    ).not.toHaveProperty('storageCleanupPending');
    expect(response?.hasStuckArchive).toBe(false);
  });

  it('does nothing for an entry a compliance delete already tombstoned', async () => {
    const seed = seedPending(GOOD_PATH);
    (seed.response as Bag).artifactArchive = {
      [ARTIFACT_ID]: { archiveStatus: 'deleted', deletedAt: 1 },
    };
    const { db, response } = makeStubDb(seed);
    const deps = makeDeps(db);
    await retryStorageCleanup(input, deps);
    expect(deps.deleteObject).not.toHaveBeenCalled();
    expect(
      (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
        .archiveStatus
    ).toBe('deleted');
  });

  it('never deletes a path outside this response and stops the sweep retrying it', async () => {
    const { db, response } = makeStubDb(
      seedPending(`quiz_response_media/other-session/${STUDENT_UID}/x.webm`)
    );
    const deps = makeDeps(db);
    await expect(retryStorageCleanup(input, deps)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(deps.deleteObject).not.toHaveBeenCalled();
    expect(
      (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
        .storageCleanupPending
    ).toBeUndefined();
    expect(response?.hasStuckArchive).toBe(false);
  });

  it.each(['syncing', 'failed', 'awaiting-drive', 'lost'])(
    'deletes nothing for a %s entry',
    async (archiveStatus) => {
      const seed = seedPending(GOOD_PATH);
      (seed.response as Bag).artifactArchive = {
        [ARTIFACT_ID]: { archiveStatus, storageCleanupPending: true },
      };
      const { db, response } = makeStubDb(seed);
      const deps = makeDeps(db);
      await retryStorageCleanup(input, deps);
      expect(deps.deleteObject).not.toHaveBeenCalled();
      expect(
        (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
      ).toEqual({ archiveStatus, storageCleanupPending: true });
    }
  );

  it('deletes nothing for an archived entry with no Drive copy', async () => {
    const seed = seedPending(GOOD_PATH);
    (seed.response as Bag).artifactArchive = {
      [ARTIFACT_ID]: { archiveStatus: 'archived', storageCleanupPending: true },
    };
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db);
    await retryStorageCleanup(input, deps);
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('leaves the flag set when the artifact is missing from the response', async () => {
    const { db, response } = makeStubDb(seedPending(GOOD_PATH));
    const deps = makeDeps(db);
    await retryStorageCleanup({ ...input, artifactId: 'gone' }, deps);
    expect(deps.deleteObject).not.toHaveBeenCalled();
    expect(
      (response?.artifactArchive as Record<string, Bag>)[ARTIFACT_ID]
        .storageCleanupPending
    ).toBe(true);
  });
});

describe('isQuizMediaResponseGranted', () => {
  const TEACHER_EMAIL = 'teacher@school.org';

  function makeGateDb(
    permission: Record<string, unknown> | null,
    profile: Record<string, unknown> | null,
    adminEmails: string[] = [],
    docs: Record<string, Record<string, unknown>> = {}
  ) {
    const snapFor = (path: string) => {
      const data = path.endsWith('/userProfile/profile')
        ? (profile ?? undefined)
        : docs[path];
      return {
        exists: data !== undefined,
        data: () => data,
        get: (field: string) => data?.[field],
      };
    };
    return {
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: () =>
            Promise.resolve({
              exists:
                name === 'global_permissions'
                  ? permission !== null
                  : adminEmails.includes(id),
              data: () => (name === 'global_permissions' ? permission : {}),
            }),
        }),
      }),
      doc: (path: string) => ({
        get: () => Promise.resolve(snapFor(path)),
      }),
    } as unknown as Parameters<typeof isQuizMediaResponseGranted>[0];
  }

  const BETA_RECORD = {
    enabled: true,
    accessLevel: 'beta',
    betaUsers: [] as string[],
  };

  it('denies a beta record when no role source lists the teacher', async () => {
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(BETA_RECORD, null),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(false);
  });

  it('grants beta via admin_settings/user_roles.betaTeachers', async () => {
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(BETA_RECORD, null, [], {
          'admin_settings/user_roles': { betaTeachers: ['Teacher@School.org'] },
        }),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(true);
  });

  it('ignores the retired admin_settings/user_roles.superAdmins list', async () => {
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(BETA_RECORD, null, [], {
          'admin_settings/user_roles': { superAdmins: [TEACHER_EMAIL] },
        }),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(false);
  });

  it("grants beta via the org membership doc's super_admin roleId", async () => {
    vi.mocked(resolveOrgIdForDomain).mockResolvedValueOnce('org-1');
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(BETA_RECORD, null, [], {
          [`organizations/org-1/members/${TEACHER_EMAIL}`]: {
            roleId: 'super_admin',
          },
        }),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(true);
  });

  it('denies when no permission record exists', async () => {
    await expect(
      isQuizMediaResponseGranted(makeGateDb(null, null), TEACHER_EMAIL, 't1')
    ).resolves.toBe(false);
  });

  it('matches a legacy building id saved on the record', async () => {
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(
          {
            enabled: true,
            accessLevel: 'public',
            buildings: ['orono-middle-school'],
          },
          { selectedBuildings: ['middle'] }
        ),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(true);
  });

  it('honors a buildings-scoped record', async () => {
    const permission = {
      enabled: true,
      accessLevel: 'public',
      buildings: ['middle'],
    };
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(permission, { selectedBuildings: ['orono-middle-school'] }),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(true);
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(permission, { selectedBuildings: ['high'] }),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(false);
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(permission, null),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(false);
  });

  it('honors a minTier-scoped record', async () => {
    const permission = {
      enabled: true,
      accessLevel: 'public',
      minTier: 'internal',
    };
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(permission, null),
        'someone@orono.k12.mn.us',
        't1'
      )
    ).resolves.toBe(true);
    await expect(
      isQuizMediaResponseGranted(
        makeGateDb(permission, null),
        TEACHER_EMAIL,
        't1'
      )
    ).resolves.toBe(false);
  });
});

describe('giving up on an unarchivable artifact (INT-A / issue #2735)', () => {
  const entryOf = (writes: Record<string, unknown>[]) => {
    const archive = writes
      .map(
        (w) =>
          (w.artifactArchive as Record<string, Record<string, unknown>>)?.[
            ARTIFACT_ID
          ]
      )
      .filter(Boolean);
    return archive[archive.length - 1] ?? {};
  };

  it('caps the retry count before the terminal status', () => {
    expect(resolveFailedArchiveStatus(1, false)).toBe('failed');
    expect(resolveFailedArchiveStatus(MAX_ARCHIVE_ATTEMPTS - 1, false)).toBe(
      'failed'
    );
    expect(resolveFailedArchiveStatus(MAX_ARCHIVE_ATTEMPTS, false)).toBe(
      'lost'
    );
    expect(resolveFailedArchiveStatus(1, true)).toBe('lost');
  });

  it("treats a missing Storage object as immediately 'lost'", async () => {
    const { db, writes } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      statObject: vi.fn(() => Promise.resolve(null)),
    });
    await expect(call(deps)).rejects.toMatchObject({ code: 'not-found' });
    const entry = entryOf(writes);
    expect(entry.archiveStatus).toBe('lost');
    expect(entry.attemptCount).toBe(1);
    const last = writes[writes.length - 1];
    expect(last.hasStuckArchive).toBe(false);
  });

  it("stays 'failed' for a retryable Drive failure until the cap", async () => {
    const { db, writes } = makeStubDb(
      baseSeed({
        response: {
          artifactArchive: {
            [ARTIFACT_ID]: {
              archiveStatus: 'failed',
              attemptCount: MAX_ARCHIVE_ATTEMPTS - 2,
            },
          },
        },
      })
    );
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    await expect(call(deps)).rejects.toThrow('Drive 503');
    const entry = entryOf(writes);
    expect(entry.archiveStatus).toBe('failed');
    expect(entry.attemptCount).toBe(MAX_ARCHIVE_ATTEMPTS - 1);
    expect(writes[writes.length - 1].hasStuckArchive).toBe(true);
  });

  it("settles at 'lost' on the attempt that reaches the cap", async () => {
    const { db, writes } = makeStubDb(
      baseSeed({
        response: {
          artifactArchive: {
            [ARTIFACT_ID]: {
              archiveStatus: 'failed',
              attemptCount: MAX_ARCHIVE_ATTEMPTS - 1,
            },
          },
        },
      })
    );
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    const error = await call(deps).catch((e: unknown) => e);
    expect(isLostArchiveError(error)).toBe(true);
    const entry = entryOf(writes);
    expect(entry.archiveStatus).toBe('lost');
    expect(entry.attemptCount).toBe(MAX_ARCHIVE_ATTEMPTS);
    expect(writes[writes.length - 1].hasStuckArchive).toBe(false);
  });

  it("settles a take that decodes past the length ceiling at 'lost' on the first attempt", async () => {
    const { db, writes } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      transcodeToM4a: vi.fn(() =>
        Promise.reject(new AudioTooLongError('too long'))
      ),
    });
    const error = await call(deps).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'invalid-argument' });
    expect(isLostArchiveError(error)).toBe(true);
    expect(entryOf(writes)).toMatchObject({
      archiveStatus: 'lost',
      attemptCount: 1,
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('counts an abandoned claim when it is claimed again', async () => {
    const abandonedAt = 1_700_000_000_000 - STUCK_ARCHIVE_AGE_MS - 1;
    const { db, writes } = makeStubDb(
      baseSeed({
        response: {
          artifactArchive: {
            [ARTIFACT_ID]: {
              archiveStatus: 'syncing',
              archiveStartedAt: abandonedAt,
              attemptCount: 1,
            },
          },
        },
      })
    );
    await call(makeDeps(db));
    const claimWrite = writes.find(
      (w) =>
        (w.artifactArchive as Record<string, Record<string, unknown>>)?.[
          ARTIFACT_ID
        ]?.archiveStatus === 'syncing'
    );
    expect(
      (claimWrite?.artifactArchive as Record<string, Record<string, unknown>>)[
        ARTIFACT_ID
      ].attemptCount
    ).toBe(2);
  });

  it("settles a claim abandoned at the attempt cap at 'lost' without running it", async () => {
    const abandonedAt = 1_700_000_000_000 - STUCK_ARCHIVE_AGE_MS - 1;
    const { db, writes } = makeStubDb(
      baseSeed({
        response: {
          artifactArchive: {
            [ARTIFACT_ID]: {
              archiveStatus: 'syncing',
              archiveStartedAt: abandonedAt,
              attemptCount: MAX_ARCHIVE_ATTEMPTS - 1,
            },
          },
        },
      })
    );
    const deps = makeDeps(db);
    const error = await call(deps).catch((e: unknown) => e);
    expect(isLostArchiveError(error)).toBe(true);
    expect(entryOf(writes)).toMatchObject({
      archiveStatus: 'lost',
      attemptCount: MAX_ARCHIVE_ATTEMPTS,
    });
    expect(writes[writes.length - 1].hasStuckArchive).toBe(false);
    expect(deps.downloadObject).not.toHaveBeenCalled();
  });

  it('does not tag a still-retryable failure as lost', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => Promise.reject(new Error('Drive 503'))),
    });
    const error = await call(deps).catch((e: unknown) => e);
    expect(isLostArchiveError(error)).toBe(false);
  });

  it("leaves a 'lost' entry out of the stuck flag", () => {
    expect(computeHasStuckArchive({ a: { archiveStatus: 'lost' } })).toBe(
      false
    );
  });
});

describe('transcodeBufferToM4a packaging guard', () => {
  it('fails loudly when ffmpeg-static is missing from the bundle', async () => {
    ffmpegState.path = null;
    try {
      await expect(transcodeBufferToM4a(Buffer.from('x'))).rejects.toThrow(
        'ffmpeg-static binary missing from the deployed package'
      );
    } finally {
      ffmpegState.path = '/usr/bin/ffmpeg';
    }
  });
});

describe('isGlobalFeatureGranted with no saved doc', () => {
  const db = (adminEmails: string[]) =>
    ({
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: () =>
            Promise.resolve({
              exists: name === 'admins' && adminEmails.includes(id),
              data: () => undefined,
            }),
        }),
      }),
    }) as unknown as Parameters<typeof isGlobalFeatureGranted>[0];

  it('passes an admin on a preview flag', async () => {
    await expect(
      isGlobalFeatureGranted(
        db(['boss@x.org']),
        'quiz-read-aloud',
        'Boss@X.org',
        'u'
      )
    ).resolves.toBe(true);
  });

  it('denies a teacher on a preview flag', async () => {
    await expect(
      isGlobalFeatureGranted(db([]), 'quiz-read-aloud', 'teacher@x.org', 'u')
    ).resolves.toBe(false);
  });

  it('denies an admin on a fail-closed feature', async () => {
    await expect(
      isGlobalFeatureGranted(
        db(['boss@x.org']),
        'quiz-media-response',
        'boss@x.org',
        'u'
      )
    ).resolves.toBe(false);
  });

  it('passes a teacher on a flag that is public with no saved doc', async () => {
    await expect(
      isGlobalFeatureGranted(db([]), 'gemini-functions', 'teacher@x.org', 'u')
    ).resolves.toBe(true);
  });

  it('applies the default tier floor to a teacher with no saved doc', async () => {
    await expect(
      isGlobalFeatureGranted(db([]), 'ai-file-context', 'teacher@x.org', 'u')
    ).resolves.toBe(false);
    await expect(
      isGlobalFeatureGranted(
        db([]),
        'ai-file-context',
        'teacher@orono.k12.mn.us',
        'u'
      )
    ).resolves.toBe(true);
    await expect(
      isGlobalFeatureGranted(
        db(['boss@x.org']),
        'ai-file-context',
        'boss@x.org',
        'u'
      )
    ).resolves.toBe(true);
  });

  it('denies everyone on an unknown feature with no saved doc', async () => {
    await expect(
      isGlobalFeatureGranted(
        db(['boss@x.org']),
        'not-a-feature',
        'boss@x.org',
        'u'
      )
    ).resolves.toBe(false);
  });
});

describe('handwriting crops', () => {
  const SCAN_ID = 'scan-7';
  const CROP_PATH = `paper_written_crops/${TEACHER_UID}/${SCAN_ID}/3/${QUESTION_ID}.webp`;

  function cropSeed(
    artifact: Record<string, unknown> = {},
    answer: Record<string, unknown> = {}
  ): SeedOptions {
    return {
      session: {
        teacherUid: TEACHER_UID,
        quizTitle: 'Unit 3 Essay',
        publicQuestions: [{ id: 'q0' }, { id: QUESTION_ID }],
      },
      paperPrivate: { [QUESTION_ID]: { scanId: SCAN_ID, status: 'pending' } },
      response: {
        studentUid: 'pseudonym-1',
        pin: '12',
        paperSeat: 3,
        answers: [
          {
            questionId: QUESTION_ID,
            paperScanId: SCAN_ID,
            ...answer,
            artifacts: [
              {
                id: ARTIFACT_ID,
                slot: 'primary',
                kind: 'handwriting',
                storagePath: CROP_PATH,
                mimeType: 'image/webp',
                uploadState: 'uploaded',
                ...artifact,
              },
            ],
          },
        ],
      },
    };
  }

  function cropDeps(db: unknown, overrides: Partial<ArchiveDeps> = {}) {
    return makeDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({ size: 40_000, contentType: 'image/webp' })
      ),
      isFeatureGranted: vi.fn(() => Promise.resolve(false)),
      ...overrides,
    });
  }

  const archiveAs = (deps: ArchiveDeps, callerUid: string | null) =>
    archiveQuizArtifactCore(
      {
        sessionId: SESSION_ID,
        responseKey: RESPONSE_KEY,
        questionId: QUESTION_ID,
        artifactId: ARTIFACT_ID,
        callerUid,
      },
      deps
    );

  it('accepts only crop paths under the session teacher', () => {
    expect(hasPaperCropStoragePrefix(CROP_PATH, TEACHER_UID, QUESTION_ID)).toBe(
      true
    );
    expect(
      hasPaperCropStoragePrefix(
        `paper_written_crops/${TEACHER_UID}/${SCAN_ID}/3/${QUESTION_ID}.png`,
        TEACHER_UID,
        QUESTION_ID
      )
    ).toBe(true);
    expect(hasPaperCropStoragePrefix(CROP_PATH, 'other', QUESTION_ID)).toBe(
      false
    );
    expect(hasPaperCropStoragePrefix(CROP_PATH, TEACHER_UID, 'q9')).toBe(false);
    expect(
      hasPaperCropStoragePrefix(
        `paper_written_crops/${TEACHER_UID}/../3/${QUESTION_ID}.webp`,
        TEACHER_UID,
        QUESTION_ID
      )
    ).toBe(false);
    expect(
      hasPaperCropStoragePrefix(
        `paper_written_crops/${TEACHER_UID}/${SCAN_ID}/0/${QUESTION_ID}.webp`,
        TEACHER_UID,
        QUESTION_ID
      )
    ).toBe(false);
    expect(hasPaperCropStoragePrefix(GOOD_PATH, TEACHER_UID, QUESTION_ID)).toBe(
      false
    );
  });

  it('archives without ffmpeg, the media gate or the take limit', async () => {
    const seed = cropSeed();
    seed.session!.publicQuestions = [
      { id: 'q0' },
      { id: QUESTION_ID, recording: { takeLimit: 0 } },
    ];
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    const result = await archiveAs(deps, null);

    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.transcodeToM4a).not.toHaveBeenCalled();
    expect(deps.isFeatureGranted).not.toHaveBeenCalled();
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      Buffer.from('source'),
      'image/webp',
      'Nguyen_Ava__Q2.webp',
      'Quiz Responses/Unit 3 Essay'
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(CROP_PATH);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('archived');
  });

  it('lets the session teacher trigger the archive', async () => {
    const { db } = makeStubDb(cropSeed());
    const result = await archiveAs(cropDeps(db), TEACHER_UID);
    expect(result.archiveStatus).toBe('archived');
  });

  it('denies the student and other callers', async () => {
    for (const caller of ['pseudonym-1', 'someone-else']) {
      const { db } = makeStubDb(cropSeed());
      const deps = cropDeps(db);
      await expect(archiveAs(deps, caller)).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(deps.uploadToDrive).not.toHaveBeenCalled();
    }
  });

  it('still denies a teacher caller on an audio take', async () => {
    const { db } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    await expect(archiveAs(deps, TEACHER_UID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('rejects a crop path outside the teacher prefix', async () => {
    const { db } = makeStubDb(
      cropSeed({
        storagePath: `paper_written_crops/other/${SCAN_ID}/3/${QUESTION_ID}.webp`,
      })
    );
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.downloadObject).not.toHaveBeenCalled();
  });

  it('refuses a crop from a superseded scan', async () => {
    const { db } = makeStubDb(cropSeed({}, { paperScanId: 'scan-8' }));
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('rejects an oversized crop', async () => {
    const { db, response } = makeStubDb(cropSeed());
    const deps = cropDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({ size: 3 * 1024 * 1024, contentType: 'image/webp' })
      ),
    });
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('failed');
  });

  it('holds the crop as awaiting-drive when the teacher has no Drive grant', async () => {
    const { db, response } = makeStubDb(cropSeed());
    const deps = cropDeps(db, {
      getAccessToken: vi.fn(() =>
        Promise.reject(
          new HttpsError('failed-precondition', 'needs-consent: none', {
            reason: 'needs-consent',
          })
        )
      ),
    });
    const result = await archiveAs(deps, null);

    expect(result).toEqual({ archiveStatus: 'awaiting-drive' });
    expect(deps.downloadObject).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('awaiting-drive');
    expect(entry.awaitingDriveSince).toBe(1_700_000_000_000);
    expect(entry.attemptCount).toBeUndefined();
    expect(response!.hasStuckArchive).toBe(false);
  });

  it('keeps the first awaiting date and archives once Drive is connected', async () => {
    const { db, response } = makeStubDb(cropSeed());
    let now = 1_700_000_000_000;
    const noDrive = () =>
      Promise.reject(new Error('needs-consent: no refresh token stored.'));
    const deps = cropDeps(db, {
      getAccessToken: vi.fn(noDrive),
      now: () => now,
    });
    await archiveAs(deps, null);
    now += 86_400_000;
    await archiveAs(deps, null);
    let entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.awaitingDriveSince).toBe(1_700_000_000_000);

    deps.getAccessToken = vi.fn(() => Promise.resolve('token'));
    const result = await archiveAs(deps, TEACHER_UID);
    expect(result.archiveStatus).toBe('archived');
    entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.awaitingDriveSince).toBeUndefined();
  });

  it('holds an audio take without counting an attempt while the teacher has no Drive grant', async () => {
    const { db, response } = makeStubDb(baseSeed());
    let now = 1_700_000_000_000;
    const deps = makeDeps(db, {
      getAccessToken: vi.fn(() =>
        Promise.reject(new Error('needs-consent: no refresh token stored.'))
      ),
      now: () => now,
    });
    for (let i = 0; i < MAX_ARCHIVE_ATTEMPTS + 2; i++) {
      await expect(call(deps)).rejects.toBeDefined();
      now += 2 * 60 * 60 * 1000;
    }
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('failed');
    expect(entry.attemptCount).toBeUndefined();
    expect(entry.awaitingDriveSince).toBe(1_700_000_000_000);
    expect(response!.hasStuckArchive).toBe(true);
    expect(deps.downloadObject).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('flags the first sweep notice for a recording waiting on Drive, then archives on reconnect', async () => {
    const { db, response } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      getAccessToken: vi.fn(() =>
        Promise.reject(new Error('needs-consent: no refresh token stored.'))
      ),
    });
    const sweep = () =>
      archiveQuizArtifactCore(
        {
          sessionId: SESSION_ID,
          responseKey: RESPONSE_KEY,
          questionId: QUESTION_ID,
          artifactId: ARTIFACT_ID,
          callerUid: null,
        },
        deps
      );
    // The student's own upload call never spends the notice.
    const student = await call(deps).catch((e: unknown) => e);
    expect(noDriveArchiveNotice(student)).toEqual({ firstNotice: false });
    const first = await sweep().catch((e: unknown) => e);
    expect(noDriveArchiveNotice(first)).toEqual({ firstNotice: true });
    const second = await sweep().catch((e: unknown) => e);
    expect(noDriveArchiveNotice(second)).toEqual({ firstNotice: false });
    expect(isLostArchiveError(second)).toBe(false);

    deps.getAccessToken = vi.fn(() => Promise.resolve('token'));
    const result = await sweep();
    expect(result.archiveStatus).toBe('archived');
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.awaitingDriveSince).toBeUndefined();
    expect(entry.driveNoticeSent).toBeUndefined();
  });

  it('starts a fresh Drive hold after Drive answers again', async () => {
    const { db, response } = makeStubDb(baseSeed());
    let now = 1_700_000_000_000;
    const deps = makeDeps(db, {
      getAccessToken: vi.fn(() =>
        Promise.reject(new Error('needs-consent: no refresh token stored.'))
      ),
      now: () => now,
    });
    await expect(call(deps)).rejects.toBeDefined();
    now += RECORDING_DRIVE_HOLD_MS - 1000;
    deps.getAccessToken = vi.fn(() => Promise.resolve('token'));
    deps.uploadToDrive = vi.fn(() => Promise.reject(new Error('Drive 503')));
    await expect(call(deps)).rejects.toBeDefined();
    let entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.awaitingDriveSince).toBeUndefined();
    deps.getAccessToken = vi.fn(() =>
      Promise.reject(new Error('needs-consent: no refresh token stored.'))
    );
    now += 2 * 60 * 60 * 1000;
    const error = await call(deps).catch((e: unknown) => e);
    expect(isLostArchiveError(error)).toBe(false);
    entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.awaitingDriveSince).toBe(now);
  });

  it('saves a recording the sweep had given up on once the student sends it again', async () => {
    const seed = baseSeed();
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'lost',
        archiveError: 'The upload never finished',
        lastAttemptAt: 1,
      },
    };
    const { db, response } = makeStubDb(seed);
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result.archiveStatus).toBe('archived');
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('archived');
  });

  it('settles a recording at lost once the Drive hold runs out', async () => {
    const { db, response } = makeStubDb(baseSeed());
    let now = 1_700_000_000_000;
    const deps = makeDeps(db, {
      getAccessToken: vi.fn(() =>
        Promise.reject(new Error('needs-consent: no refresh token stored.'))
      ),
      now: () => now,
    });
    await expect(call(deps)).rejects.toBeDefined();
    now += RECORDING_DRIVE_HOLD_MS;
    const error = await call(deps).catch((e: unknown) => e);
    expect(isLostArchiveError(error)).toBe(true);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('lost');
    expect(response!.hasStuckArchive).toBe(false);
  });

  it('recognizes needs-consent by details or message', () => {
    expect(
      isNeedsConsentError(
        new HttpsError('failed-precondition', 'x', { reason: 'needs-consent' })
      )
    ).toBe(true);
    expect(isNeedsConsentError(new Error('needs-consent: gone'))).toBe(true);
    expect(isNeedsConsentError(new Error('Drive 503'))).toBe(false);
  });

  it('cleans up a pending crop transit object under the teacher prefix', async () => {
    const seed = cropSeed();
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'archived',
        driveFileId: 'drive-1',
        storageCleanupPending: true,
      },
    };
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    await retryStorageCleanup(
      {
        sessionId: SESSION_ID,
        responseKey: RESPONSE_KEY,
        questionId: QUESTION_ID,
        artifactId: ARTIFACT_ID,
      },
      deps
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(CROP_PATH);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.storageCleanupPending).toBeUndefined();
  });

  const VICTIM_PATH = `paper_written_crops/${TEACHER_UID}/${SCAN_ID}/4/${QUESTION_ID}.webp`;

  it('refuses to archive another seat crop named in the artifacts', async () => {
    const { db } = makeStubDb(cropSeed({ storagePath: VICTIM_PATH }));
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('refuses a seeded driveFileId entry pointing at another seat crop', async () => {
    const seed = cropSeed({ storagePath: VICTIM_PATH });
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: { archiveStatus: 'failed', driveFileId: 'forged' },
    };
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('settles a refused entry that already has a Drive copy, without deleting Storage or mailing a loss', async () => {
    const seed = cropSeed({ storagePath: VICTIM_PATH });
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'failed',
        driveFileId: 'drive-1',
        attemptCount: 2,
      },
    };
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    const refusal: unknown = await archiveAs(deps, null).catch(
      (e: unknown) => e
    );
    expect(refusal).toMatchObject({ code: 'permission-denied' });
    expect(isLostArchiveError(refusal)).toBe(false);
    expect(deps.deleteObject).not.toHaveBeenCalled();
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('archived');
    expect(entry.driveFileId).toBe('drive-1');
    expect(response!.hasStuckArchive).toBe(false);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('settling a refused entry deletes only the transit object recorded at upload', async () => {
    const seed = cropSeed({ storagePath: VICTIM_PATH });
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'failed',
        driveFileId: 'drive-1',
        sourcePath: CROP_PATH,
      },
    };
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.deleteObject).toHaveBeenCalledTimes(1);
    expect(deps.deleteObject).toHaveBeenCalledWith(CROP_PATH);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('archived');
    expect(entry.sourcePath).toBe(CROP_PATH);
  });

  it.each([
    'pronunciation-models/model.onnx',
    `paper_written_crops/other-teacher/${SCAN_ID}/3/${QUESTION_ID}.webp`,
    `quiz_response_media/other-session/${RESPONSE_KEY}/take.webm`,
  ])('never deletes a forged sourcePath %s when settling', async (forged) => {
    const seed = cropSeed({ storagePath: VICTIM_PATH });
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'failed',
        driveFileId: 'drive-1',
        sourcePath: forged,
      },
    };
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(archiveAs(deps, TEACHER_UID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.statObject).not.toHaveBeenCalledWith(forged);
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('refuses a crop when the response has no server-written seat or scan', async () => {
    for (const mutate of [
      (seed: SeedOptions) => delete seed.response!.paperSeat,
      (seed: SeedOptions) => delete seed.paperPrivate,
    ]) {
      const seed = cropSeed();
      mutate(seed);
      const { db } = makeStubDb(seed);
      const deps = cropDeps(db);
      await expect(archiveAs(deps, null)).rejects.toMatchObject({
        code: 'permission-denied',
      });
      expect(deps.deleteObject).not.toHaveBeenCalled();
    }
  });

  it('archives only the expected object when a same-id artifact comes first', async () => {
    const seed = cropSeed();
    const answer = (seed.response!.answers as Bag[])[0];
    answer.artifacts = [
      { ...(answer.artifacts as Bag[])[0], storagePath: VICTIM_PATH },
      ...(answer.artifacts as Bag[]),
    ];
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(
      archiveQuizArtifactCore(
        {
          sessionId: SESSION_ID,
          responseKey: RESPONSE_KEY,
          questionId: QUESTION_ID,
          artifactId: ARTIFACT_ID,
          expectedStoragePath: CROP_PATH,
          callerUid: null,
        },
        deps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('resolves a hybrid seat from paperWrittenSeat and never from the path', async () => {
    const seed = cropSeed();
    delete seed.response!.paperSeat;
    seed.response!.paperWrittenSeat = 3;
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).resolves.toMatchObject({
      archiveStatus: 'archived',
    });
    const forged = cropSeed({ storagePath: VICTIM_PATH });
    delete forged.response!.paperSeat;
    forged.response!.paperWrittenSeat = 3;
    const other = cropDeps(makeStubDb(forged).db);
    await expect(archiveAs(other, null)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(other.deleteObject).not.toHaveBeenCalled();
  });

  it('archives a kept crop after a re-import moved the seat', async () => {
    const seed = cropSeed();
    seed.response!.paperSeat = 5;
    seed.paperPrivate![QUESTION_ID].seat = 3;
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(archiveAs(deps, null)).resolves.toMatchObject({
      archiveStatus: 'archived',
    });
    expect(deps.deleteObject).toHaveBeenCalledWith(CROP_PATH);
  });

  it('settles a pending crop whose seat moved without a recorded seat at lost', async () => {
    const seed = cropSeed();
    seed.response!.paperSeat = 5;
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'failed',
        attemptCount: 1,
        lastAttemptAt: 1,
      },
    };
    seed.response!.hasStuckArchive = true;
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    const error: unknown = await archiveAs(deps, null).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'permission-denied' });
    expect(isLostArchiveError(error)).toBe(true);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.archiveStatus).toBe('lost');
    expect(response!.hasStuckArchive).toBe(false);
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });

  it('writes no entry when a fresh refusal has nothing pending', async () => {
    const { db, response } = makeStubDb(cropSeed({ storagePath: VICTIM_PATH }));
    const error: unknown = await archiveAs(cropDeps(db), null).catch(
      (e: unknown) => e
    );
    expect(isLostArchiveError(error)).toBe(false);
    expect(response!.artifactArchive).toBeUndefined();
  });

  it('stops retrying cleanup of a moved-seat crop without deleting it', async () => {
    const seed = cropSeed();
    seed.response!.paperSeat = 5;
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'archived',
        driveFileId: 'drive-1',
        storageCleanupPending: true,
      },
    };
    seed.response!.hasStuckArchive = true;
    const { db, response } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(
      retryStorageCleanup(
        {
          sessionId: SESSION_ID,
          responseKey: RESPONSE_KEY,
          questionId: QUESTION_ID,
          artifactId: ARTIFACT_ID,
        },
        deps
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(deps.deleteObject).not.toHaveBeenCalled();
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.storageCleanupPending).toBeUndefined();
    expect(response!.hasStuckArchive).toBe(false);
  });

  it('records the archived source path', async () => {
    const { db, response } = makeStubDb(cropSeed());
    await archiveAs(cropDeps(db), null);
    const entry = (response!.artifactArchive as Bag)[ARTIFACT_ID] as Bag;
    expect(entry.sourcePath).toBe(CROP_PATH);
  });

  it('refuses to clean up another seat crop', async () => {
    const seed = cropSeed({ storagePath: VICTIM_PATH });
    seed.response!.artifactArchive = {
      [ARTIFACT_ID]: {
        archiveStatus: 'archived',
        driveFileId: 'drive-1',
        storageCleanupPending: true,
      },
    };
    const { db } = makeStubDb(seed);
    const deps = cropDeps(db);
    await expect(
      retryStorageCleanup(
        {
          sessionId: SESSION_ID,
          responseKey: RESPONSE_KEY,
          questionId: QUESTION_ID,
          artifactId: ARTIFACT_ID,
        },
        deps
      )
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(deps.deleteObject).not.toHaveBeenCalled();
  });
});

describe('isQuizWhiteboardResponseGranted', () => {
  const PUBLIC = { enabled: true, accessLevel: 'public' };
  function makeDb(
    records: Record<string, Record<string, unknown>>,
    adminEmails: string[] = []
  ) {
    return {
      collection: (name: string) => ({
        doc: (id: string) => ({
          get: () =>
            Promise.resolve({
              exists:
                name === 'global_permissions'
                  ? id in records
                  : adminEmails.includes(id),
              data: () => (name === 'global_permissions' ? records[id] : {}),
              get: () => undefined,
            }),
        }),
      }),
      doc: () => ({
        get: () => Promise.resolve({ exists: false, data: () => undefined }),
      }),
    } as unknown as Parameters<typeof isQuizWhiteboardResponseGranted>[0];
  }

  it('grants only when both flags grant', async () => {
    const both = makeDb({
      'quiz-media-response': PUBLIC,
      'quiz-whiteboard-response': PUBLIC,
    });
    await expect(
      isQuizWhiteboardResponseGranted(both, 't@school.org', 't1')
    ).resolves.toBe(true);
    const mediaOnly = makeDb({ 'quiz-media-response': PUBLIC });
    await expect(
      isQuizWhiteboardResponseGranted(mediaOnly, 't@school.org', 't1')
    ).resolves.toBe(false);
    const whiteboardOnly = makeDb({ 'quiz-whiteboard-response': PUBLIC });
    await expect(
      isQuizWhiteboardResponseGranted(whiteboardOnly, 't@school.org', 't1')
    ).resolves.toBe(false);
  });

  it('denies an admin while the whiteboard record is missing', async () => {
    const db = makeDb({ 'quiz-media-response': PUBLIC }, ['a@school.org']);
    await expect(
      isQuizWhiteboardResponseGranted(db, 'a@school.org', 'a1')
    ).resolves.toBe(false);
  });
});

describe('whiteboard takes', () => {
  const PICTURE_ID = 'wb-pic-1';
  const LOG_ID = 'wb-log-1';
  const AUDIO_ID = 'wb-audio-1';
  const pathFor = (id: string, ext: string) =>
    `quiz_response_media/${SESSION_ID}/${RESPONSE_KEY}/${id}.${ext}`;

  function whiteboardSeed(
    take: Record<string, unknown> = {},
    takeLimit: number | null = null
  ): SeedOptions {
    return {
      session: {
        teacherUid: TEACHER_UID,
        quizTitle: 'Unit 4 Graphing',
        publicQuestions: [
          { id: 'q0' },
          { id: QUESTION_ID, recording: { mode: 'whiteboard', takeLimit } },
        ],
      },
      response: {
        studentUid: STUDENT_UID,
        answers: [
          {
            questionId: QUESTION_ID,
            takeIndex: 1,
            artifacts: [
              {
                id: AUDIO_ID,
                kind: 'audio',
                storagePath: pathFor(AUDIO_ID, 'webm'),
                mimeType: 'audio/webm',
                uploadState: 'pending',
              },
              {
                id: PICTURE_ID,
                kind: 'whiteboard',
                part: 'picture',
                storagePath: pathFor(PICTURE_ID, 'png'),
                mimeType: 'image/png',
                uploadState: 'pending',
              },
              {
                id: LOG_ID,
                kind: 'whiteboard',
                part: 'log',
                storagePath: pathFor(LOG_ID, 'json'),
                mimeType: 'application/json',
                uploadState: 'pending',
              },
            ],
            ...take,
          },
        ],
      },
    };
  }

  const statAs = (contentType: string, size = 50_000) =>
    vi.fn(() => Promise.resolve({ size, contentType }));

  const archive = (
    deps: ArchiveDeps,
    artifactId: string,
    callerUid: string | null = STUDENT_UID
  ) =>
    archiveQuizArtifactCore(
      {
        sessionId: SESSION_ID,
        responseKey: RESPONSE_KEY,
        questionId: QUESTION_ID,
        artifactId,
        callerUid,
      },
      deps
    );

  it('archives the picture as a take-numbered PNG without transcoding', async () => {
    const { db, response } = makeStubDb(whiteboardSeed({ takeIndex: 2 }));
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    await expect(archive(deps, PICTURE_ID)).resolves.toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.transcodeToM4a).not.toHaveBeenCalled();
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      Buffer.from('source'),
      'image/png',
      'Nguyen_Ava__Q2_take2.png',
      'Quiz Responses/Unit 4 Graphing'
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(pathFor(PICTURE_ID, 'png'));
    const entry = (response!.artifactArchive as Bag)[PICTURE_ID] as Bag;
    expect(entry.archiveStatus).toBe('archived');
  });

  it('archives the drawing log as JSON', async () => {
    const { db } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db, { statObject: statAs('application/json') });
    await archive(deps, LOG_ID);
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      Buffer.from('source'),
      'application/json',
      'Nguyen_Ava__Q2_take1.json',
      'Quiz Responses/Unit 4 Graphing'
    );
  });

  it("names the take's audio with the same take number", async () => {
    const { db } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db);
    await archive(deps, AUDIO_ID);
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      Buffer.from('m4a'),
      'audio/mp4',
      'Nguyen_Ava__Q2_take1.m4a',
      'Quiz Responses/Unit 4 Graphing'
    );
  });

  it('refuses when the whiteboard flag is off, even with media on', async () => {
    const { db } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db, {
      statObject: statAs('image/png'),
      isWhiteboardGranted: vi.fn(() => Promise.resolve(false)),
    });
    await expect(archive(deps, PICTURE_ID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.downloadObject).not.toHaveBeenCalled();
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('refuses when the media flag is off, even with the whiteboard flag on', async () => {
    const { db } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db, {
      statObject: statAs('application/json'),
      isFeatureGranted: vi.fn(() => Promise.resolve(false)),
    });
    await expect(archive(deps, LOG_ID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('refuses the session teacher and other callers', async () => {
    const { db } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    for (const caller of [TEACHER_UID, 'someone-else']) {
      await expect(archive(deps, PICTURE_ID, caller)).rejects.toMatchObject({
        code: 'permission-denied',
      });
    }
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('refuses a whiteboard artifact with no known part', async () => {
    const seed = whiteboardSeed();
    const answers = (seed.response as { answers: Bag[] }).answers;
    (answers[0].artifacts as Bag[])[1].part = 'thumbnail';
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    await expect(archive(deps, PICTURE_ID)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('settles a part whose stored type does not match at lost', async () => {
    const { db, response } = makeStubDb(whiteboardSeed());
    const deps = makeDeps(db, { statObject: statAs('application/json') });
    await expect(archive(deps, PICTURE_ID)).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(deps.downloadObject).not.toHaveBeenCalled();
    const entry = (response!.artifactArchive as Bag)[PICTURE_ID] as Bag;
    expect(entry.archiveStatus).toBe('lost');
  });

  it('caps the picture at 10 MB and the log at 5 MB', async () => {
    const MB = 1024 * 1024;
    const okPic = makeStubDb(whiteboardSeed());
    await expect(
      archive(
        makeDeps(okPic.db, { statObject: statAs('image/png', 10 * MB) }),
        PICTURE_ID
      )
    ).resolves.toMatchObject({ archiveStatus: 'archived' });
    const bigPic = makeStubDb(whiteboardSeed());
    await expect(
      archive(
        makeDeps(bigPic.db, { statObject: statAs('image/png', 10 * MB + 1) }),
        PICTURE_ID
      )
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    const bigLog = makeStubDb(whiteboardSeed());
    await expect(
      archive(
        makeDeps(bigLog.db, {
          statObject: statAs('application/json', 5 * MB + 1),
        }),
        LOG_ID
      )
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('rejects a path outside this response', async () => {
    const seed = whiteboardSeed();
    const answers = (seed.response as { answers: Bag[] }).answers;
    (answers[0].artifacts as Bag[])[1].storagePath =
      `quiz_response_media/${SESSION_ID}/other-key/${PICTURE_ID}.png`;
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    await expect(archive(deps, PICTURE_ID)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('counts the take limit per take, not per file', async () => {
    const { db } = makeStubDb(whiteboardSeed({}, 1));
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    await expect(archive(deps, PICTURE_ID)).resolves.toMatchObject({
      archiveStatus: 'archived',
    });
  });

  it('refuses a new take past the limit', async () => {
    const seed = whiteboardSeed({ takeIndex: 2 }, 1);
    const answers = (seed.response as { answers: Bag[] }).answers;
    answers.unshift({
      questionId: QUESTION_ID,
      takeIndex: 1,
      artifacts: [
        {
          id: 'old-pic',
          kind: 'whiteboard',
          part: 'picture',
          uploadState: 'uploaded',
        },
        {
          id: 'old-log',
          kind: 'whiteboard',
          part: 'log',
          uploadState: 'uploaded',
        },
      ],
    });
    const { db } = makeStubDb(seed);
    const deps = makeDeps(db, { statObject: statAs('image/png') });
    await expect(archive(deps, PICTURE_ID)).rejects.toMatchObject({
      code: 'resource-exhausted',
    });
  });
});
