import { describe, it, expect, vi } from 'vitest';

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

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: (_opts: unknown, handler: unknown) => handler,
  onDocumentUpdated: (_opts: unknown, handler: unknown) => handler,
  onDocumentDeleted: (_opts: unknown, handler: unknown) => handler,
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: unknown) => handler,
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `secret:${name}` }),
}));

vi.mock('./functionsInit', () => ({}));
vi.mock('./googleOAuth', () => ({
  refreshGoogleAccessTokenForUid: vi.fn(),
}));
vi.mock('./secrets', () => ({
  GOOGLE_OAUTH_CLIENT_ID: { value: () => 'secret:gid' },
}));

import {
  CLEANUP_QUEUE_COLLECTION,
  MAX_ARCHIVE_ATTEMPTS,
  ORPHAN_OBJECT_AGE_MS,
  type WallArchiveDeps,
} from './activityWallArchive';
import {
  archiveProjectUploadCore,
  type ArchiveProjectUploadRequest,
} from './projectUploadArchive';
import {
  MAX_PRE_CLAIM_SWEEPS,
  MAX_SCANNED_PER_RUN,
  MAX_UPLOADS_PER_RUN,
  PROJECT_BACKFILL_CURSOR_DOC,
  PROJECT_CONSENT_BACKOFF_MS,
  PROJECT_RETRY_BUDGET_MS,
  PROJECT_RETRY_BASE_MS,
  PROJECT_RETRY_MAX_BACKOFF_MS,
  UPLOAD_PAGE_SIZE,
  isStuckProjectUpload,
  parseProjectObjectName,
  projectRetryDelayMs,
  runSweepProjectUploadArchives,
  type ProjectSweepDeps,
} from './sweepProjectUploadArchives';

const RUN_ID = 'teacher-1_project-abc';
const NOW = 1_700_000_000_000;
const uploadPath = (id: string, group = 'g1') =>
  `project_runs/${RUN_ID}/groups/${group}/uploads/${id}`;
const objectPath = (id: string, group = 'g1') =>
  `project_uploads/${RUN_ID}/${group}/${id}/poster.pdf`;

type Bag = Record<string, unknown>;
const isDelete = (v: unknown) =>
  typeof v === 'object' && v !== null && '__delete' in (v as Bag);

function makeFakeDb(seed: Record<string, Bag>) {
  const docs = new Map<string, Bag>(
    Object.entries(seed).map(([k, v]) => [k, { ...v }])
  );
  const merge = (path: string, patch: Bag, replace = false) => {
    const target = replace ? {} : { ...(docs.get(path) ?? {}) };
    for (const [k, v] of Object.entries(patch)) {
      if (isDelete(v)) delete target[k];
      else target[k] = v;
    }
    docs.set(path, target);
  };
  const ref = (path: string): Bag => {
    const parts = path.split('/');
    const parentPath = parts.slice(0, -1).join('/');
    return {
      id: parts[parts.length - 1],
      path,
      parent: collRef(parentPath),
      get: () => Promise.resolve(snap(path)),
      set: (data: Bag, opts?: { merge?: boolean }) => {
        merge(path, data, !opts?.merge);
        return Promise.resolve();
      },
      update: (data: Bag) => {
        if (!docs.has(path)) return Promise.reject(new Error('not-found'));
        merge(path, data);
        return Promise.resolve();
      },
      create: (data: Bag) => {
        if (docs.has(path)) return Promise.reject(new Error('exists'));
        merge(path, data, true);
        return Promise.resolve();
      },
      delete: () => {
        docs.delete(path);
        return Promise.resolve();
      },
      collection: (name: string) => collRef(`${path}/${name}`),
    };
  };
  const collRef = (path: string): Bag => {
    const parts = path.split('/');
    const parentDoc = parts.length > 1 ? parts.slice(0, -1).join('/') : null;
    return {
      id: parts[parts.length - 1],
      path,
      get parent() {
        return parentDoc ? ref(parentDoc) : null;
      },
      doc: (id: string) => ref(`${path}/${id}`),
    };
  };
  const snap = (path: string) => ({
    id: path.split('/').pop(),
    exists: docs.has(path),
    ref: ref(path),
    data: () => (docs.has(path) ? { ...docs.get(path) } : undefined),
  });
  const groupQuery = (
    name: string,
    filters: Array<(d: Bag) => boolean>,
    order: string | null,
    limit: number,
    after: string | null
  ): Bag => ({
    where: (field: string, op: string, value: unknown) =>
      groupQuery(
        name,
        [
          ...filters,
          (d) =>
            op === 'in'
              ? (value as unknown[]).includes(d[field])
              : d[field] === value,
        ],
        order,
        limit,
        after
      ),
    orderBy: (field: string) => groupQuery(name, filters, field, limit, after),
    limit: (n: number) => groupQuery(name, filters, order, n, after),
    startAfter: (s: { ref: { path: string } }) =>
      groupQuery(name, filters, order, limit, s.ref.path),
    get: () => {
      let paths = [...docs.keys()]
        .filter((p) => {
          const parts = p.split('/');
          return parts.length % 2 === 0 && parts[parts.length - 2] === name;
        })
        .filter((p) => filters.every((f) => f(docs.get(p) ?? {})))
        .sort();
      if (order) {
        paths = paths.sort(
          (a, b) =>
            Number(docs.get(a)?.[order] ?? 0) -
              Number(docs.get(b)?.[order] ?? 0) || a.localeCompare(b)
        );
      }
      const from = after ? paths.indexOf(after) + 1 : 0;
      const page = paths.slice(from, from + limit).map(snap);
      return Promise.resolve({
        empty: page.length === 0,
        size: page.length,
        docs: page,
      });
    },
  });
  const db = {
    collection: (name: string) => collRef(name),
    doc: (path: string) => ref(path),
    collectionGroup: (name: string) =>
      groupQuery(name, [], null, Infinity, null),
    runTransaction: async <T>(fn: (tx: Bag) => Promise<T>): Promise<T> =>
      fn({
        get: (r: { path: string }) => Promise.resolve(snap(r.path)),
        set: (r: { path: string }, data: Bag, opts?: { merge?: boolean }) => {
          merge(r.path, data, !opts?.merge);
        },
      }),
  };
  return { db, docs };
}

function sweepDeps(overrides: Partial<ProjectSweepDeps> = {}) {
  return {
    archiveOne: vi.fn(() => Promise.resolve()),
    listObjects: vi.fn(() => Promise.resolve([])),
    deleteObject: vi.fn(() => Promise.resolve()),
    now: () => NOW,
    ...overrides,
  } satisfies ProjectSweepDeps;
}

const runAndGroup = {
  [`project_runs/${RUN_ID}`]: { teacherUid: 'teacher-1', title: 'Poster' },
  [`project_runs/${RUN_ID}/groups/g1`]: { name: 'Otters' },
};

const upload = (id: string, overrides: Bag = {}): Bag => ({
  fileName: 'poster.pdf',
  contentType: 'application/pdf',
  uploadedAt: NOW - PROJECT_RETRY_BASE_MS,
  storagePath: objectPath(id),
  archiveStatus: 'firebase',
  ...overrides,
});

function coreDeps(db: unknown, overrides: Partial<WallArchiveDeps> = {}) {
  return {
    db: db as WallArchiveDeps['db'],
    statObject: vi.fn(() =>
      Promise.resolve({ size: 2048, contentType: 'application/pdf' })
    ),
    downloadObject: vi.fn(() => Promise.resolve(Buffer.from('bytes'))),
    readObjectHead: vi.fn(() => Promise.resolve(Buffer.from('%PDF'))),
    downloadObjectToTempFile: vi.fn(() => Promise.resolve('/tmp/x')),
    deleteObject: vi.fn(() => Promise.resolve()),
    getAccessToken: vi.fn(() => Promise.resolve('token')),
    getUserEmail: vi.fn(() => Promise.resolve('teacher@school.org')),
    uploadToDrive: vi.fn(() => Promise.resolve({ id: 'drive-1' })),
    uploadFileToDrive: vi.fn(() => Promise.resolve({ id: 'drive-big' })),
    discardTempFile: vi.fn(() => Promise.resolve()),
    setDrivePermission: vi.fn(() => Promise.resolve()),
    deleteDriveFile: vi.fn(() => Promise.resolve()),
    removeSharedPermissions: vi.fn(() => Promise.resolve()),
    recordDriveUpload: vi.fn(() => Promise.resolve()),
    isRecordedDriveUpload: vi.fn(() => Promise.resolve(true)),
    now: () => NOW,
    ...overrides,
  } satisfies WallArchiveDeps;
}

describe('project upload sweep helpers', () => {
  it('backs off exponentially per attempt and caps the wait', () => {
    expect(projectRetryDelayMs(0)).toBe(PROJECT_RETRY_BASE_MS);
    expect(projectRetryDelayMs(2)).toBe(4 * PROJECT_RETRY_BASE_MS);
    expect(projectRetryDelayMs(20)).toBe(PROJECT_RETRY_MAX_BACKOFF_MS);
  });

  it('treats only retryable uploads past their backoff as stuck', () => {
    expect(isStuckProjectUpload(upload('u'), NOW)).toBe(true);
    expect(
      isStuckProjectUpload(upload('u', { uploadedAt: NOW - 1000 }), NOW)
    ).toBe(false);
    const failedTwice = upload('u', {
      archiveStatus: 'failed',
      attemptCount: 2,
      uploadedAt: 1,
      lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
    });
    expect(isStuckProjectUpload(failedTwice, NOW)).toBe(false);
    expect(
      isStuckProjectUpload(failedTwice, NOW + 2 * PROJECT_RETRY_BASE_MS)
    ).toBe(true);
    expect(
      isStuckProjectUpload(
        upload('u', { archiveStatus: 'archived', storagePath: undefined }),
        NOW
      )
    ).toBe(false);
    expect(
      isStuckProjectUpload(upload('u', { archiveStatus: 'lost' }), NOW)
    ).toBe(false);
    expect(
      isStuckProjectUpload(upload('u', { uploadedAt: undefined }), NOW)
    ).toBe(true);
    expect(isStuckProjectUpload(upload('u', { uploadedAt: 0 }), NOW)).toBe(
      true
    );
    expect(isStuckProjectUpload(upload('u', { uploadedAt: -5 }), NOW)).toBe(
      true
    );
  });

  it('backs a consent failure off for a day and a pre-claim throw by its sweep stamps', () => {
    const consent = upload('u', {
      archiveStatus: 'failed',
      archiveErrorReason: 'needs-consent',
      uploadedAt: 1,
      lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
    });
    expect(isStuckProjectUpload(consent, NOW)).toBe(false);
    expect(
      isStuckProjectUpload(consent, NOW + PROJECT_CONSENT_BACKOFF_MS)
    ).toBe(true);
    const threwBeforeClaim = upload('u', {
      uploadedAt: 1,
      sweepAttempts: 3,
      sweepAttemptedAt: NOW,
    });
    expect(
      isStuckProjectUpload(threwBeforeClaim, NOW + 4 * PROJECT_RETRY_BASE_MS)
    ).toBe(false);
    expect(
      isStuckProjectUpload(threwBeforeClaim, NOW + 8 * PROJECT_RETRY_BASE_MS)
    ).toBe(true);
  });

  it('parses only the exact project upload object shape', () => {
    expect(parseProjectObjectName(objectPath('u1'))).toEqual({
      runId: RUN_ID,
      groupId: 'g1',
      uploadId: 'u1',
    });
    expect(
      parseProjectObjectName(`project_uploads/${RUN_ID}/g1/u1`)
    ).toBeNull();
    expect(
      parseProjectObjectName(`project_uploads/${RUN_ID}/g1/u1/a/b.pdf`)
    ).toBeNull();
    expect(parseProjectObjectName('activity_wall_media/s/x/y.jpg')).toBeNull();
  });
});

describe('runSweepProjectUploadArchives', () => {
  it('retries stuck firebase, failed and stale syncing uploads but not fresh, done or unrelated docs', async () => {
    const { db } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('stuck')]: upload('stuck'),
      [uploadPath('failed')]: upload('failed', {
        archiveStatus: 'failed',
        attemptCount: 1,
        uploadedAt: 1,
        lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
      }),
      [uploadPath('stale')]: upload('stale', {
        archiveStatus: 'syncing',
        archiveStartedAt: NOW - PROJECT_RETRY_BASE_MS,
      }),
      [uploadPath('fresh')]: upload('fresh', { uploadedAt: NOW - 1000 }),
      [uploadPath('done')]: { archiveStatus: 'archived', uploadedAt: 1 },
      ['other/x/uploads/stray']: upload('stray'),
    });
    const retried: string[] = [];
    const deps = sweepDeps({
      archiveOne: (input) => {
        retried.push(input.uploadId);
        return Promise.resolve();
      },
    });
    const summary = await runSweepProjectUploadArchives(db as never, deps);
    expect(retried.sort()).toEqual(['failed', 'stale', 'stuck']);
    expect(summary.retried).toBe(3);
    expect(summary.recovered).toBe(3);
    expect(summary.phaseErrors).toEqual([]);
  });

  it('retries a newer stuck upload even behind more than a run of consent failures', async () => {
    const seed: Record<string, Bag> = { ...runAndGroup };
    for (let i = 0; i < MAX_UPLOADS_PER_RUN + 20; i++) {
      const id = `c${String(i).padStart(4, '0')}`;
      seed[uploadPath(id)] = upload(id, {
        archiveStatus: 'failed',
        archiveErrorReason: 'needs-consent',
        uploadedAt: 1 + i,
        lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
      });
    }
    seed[uploadPath('fresh-stuck')] = upload('fresh-stuck');
    const { db } = makeFakeDb(seed);
    const retried: string[] = [];
    const summary = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({
        archiveOne: (input) => {
          retried.push(input.uploadId);
          return Promise.resolve();
        },
      })
    );
    expect(retried).toEqual(['fresh-stuck']);
    expect(summary.scanned).toBe(MAX_UPLOADS_PER_RUN + 21);
  });

  it('settles untimed and foreign-path records so a real stuck upload is still retried', async () => {
    const seed: Record<string, Bag> = { ...runAndGroup };
    const FOREIGN = MAX_SCANNED_PER_RUN;
    const UNTIMED = MAX_UPLOADS_PER_RUN * 2 + 100;
    for (let i = 0; i < FOREIGN; i++) {
      const id = `f${String(i).padStart(5, '0')}`;
      seed[uploadPath(id)] = upload(id, {
        uploadedAt: 0,
        fileName: 'a/b.pdf',
        storagePath: `project_uploads/${RUN_ID}/g1/${id}/a/b.pdf`,
      });
    }
    for (let i = 0; i < UNTIMED; i++) {
      const id = `t${String(i).padStart(5, '0')}`;
      seed[uploadPath(id)] = upload(id, { uploadedAt: -1 });
    }
    seed[uploadPath('real')] = upload('real');
    const { db, docs } = makeFakeDb(seed);
    const archiveOne = vi.fn((input: ArchiveProjectUploadRequest) =>
      input.uploadId === 'real'
        ? Promise.resolve()
        : Promise.reject(
            Object.assign(new Error('The uploaded file is gone.'), {
              code: 'not-found',
            })
          )
    );
    let runs = 0;
    while (
      runs < 6 &&
      !archiveOne.mock.calls.some(([input]) => input.uploadId === 'real')
    ) {
      await runSweepProjectUploadArchives(
        db as never,
        sweepDeps({ archiveOne, now: () => NOW + runs * 1000 })
      );
      runs++;
    }
    expect(
      archiveOne.mock.calls.some(([input]) => input.uploadId === 'real')
    ).toBe(true);
    expect(runs).toBeLessThanOrEqual(4);
    expect(
      archiveOne.mock.calls.some(([input]) => input.uploadId.startsWith('f'))
    ).toBe(false);
    expect(docs.get(uploadPath('f00000'))?.archiveStatus).toBe('lost');
    expect(docs.get(uploadPath('t00000'))?.archiveStatus).toBe('lost');
    const second = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({ archiveOne, now: () => NOW + 10_000 })
    );
    expect(second.scanned).toBeLessThanOrEqual(1);
  });

  it('backs off an upload whose retry throws before the claim', async () => {
    const { db, docs } = makeFakeDb({
      [uploadPath('orphan-run')]: upload('orphan-run'),
    });
    const archiveOne = vi.fn(() => Promise.reject(new Error('Run not found')));
    await runSweepProjectUploadArchives(db as never, sweepDeps({ archiveOne }));
    expect(docs.get(uploadPath('orphan-run'))).toMatchObject({
      sweepAttempts: 1,
      sweepAttemptedAt: NOW,
    });
    await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({ archiveOne, now: () => NOW + PROJECT_RETRY_BASE_MS })
    );
    expect(archiveOne).toHaveBeenCalledTimes(1);
    await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({ archiveOne, now: () => NOW + 2 * PROJECT_RETRY_BASE_MS })
    );
    expect(archiveOne).toHaveBeenCalledTimes(2);
  });

  it('settles an upload whose run is gone as lost through the real core, so the orphan phase frees it', async () => {
    const { db, docs } = makeFakeDb({
      [uploadPath('orphan-run')]: upload('orphan-run'),
    });
    const core = coreDeps(db);
    const archiveOne = vi.fn(async (input: ArchiveProjectUploadRequest) => {
      await archiveProjectUploadCore(core, input);
    });
    const deleteObject = vi.fn(() => Promise.resolve());
    const summary = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({
        archiveOne,
        deleteObject,
        listObjects: vi.fn(() =>
          Promise.resolve([
            {
              name: objectPath('orphan-run'),
              createdAt: NOW - ORPHAN_OBJECT_AGE_MS - 1,
            },
          ])
        ),
      })
    );
    expect(summary.settledLost).toBe(1);
    expect(docs.get(uploadPath('orphan-run'))).toMatchObject({
      archiveStatus: 'lost',
      archiveError: 'Project run not found.',
    });
    expect(deleteObject).toHaveBeenCalledWith(objectPath('orphan-run'));
    await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({ archiveOne, now: () => NOW + PROJECT_RETRY_MAX_BACKOFF_MS })
    );
    expect(archiveOne).toHaveBeenCalledTimes(1);
  });

  it('settles a pre-claim failure as lost after the last allowed sweep', async () => {
    const failing = (id: string, sweepAttempts: number, extra: Bag = {}) =>
      upload(id, {
        uploadedAt: 1,
        sweepAttempts,
        sweepAttemptedAt: NOW - PROJECT_RETRY_MAX_BACKOFF_MS,
        ...extra,
      });
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('last')]: failing('last', MAX_PRE_CLAIM_SWEEPS - 1),
      [uploadPath('early')]: failing('early', MAX_PRE_CLAIM_SWEEPS - 2),
      [uploadPath('consent')]: failing('consent', MAX_PRE_CLAIM_SWEEPS - 1, {
        archiveStatus: 'failed',
        archiveErrorReason: 'needs-consent',
        lastAttemptAt: NOW - PROJECT_CONSENT_BACKOFF_MS,
        sweepAttemptedAt: NOW - PROJECT_CONSENT_BACKOFF_MS,
      }),
      [uploadPath('claimed')]: failing('claimed', MAX_PRE_CLAIM_SWEEPS - 1, {
        archiveStatus: 'failed',
        attemptCount: 1,
        lastAttemptAt: NOW - PROJECT_RETRY_MAX_BACKOFF_MS,
      }),
    });
    const archiveOne = vi.fn(() =>
      Promise.reject(new Error('Upload path is not its own.'))
    );
    const summary = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({ archiveOne })
    );
    expect(archiveOne).toHaveBeenCalledTimes(4);
    expect(summary.settledLost).toBe(1);
    expect(docs.get(uploadPath('last'))).toMatchObject({
      archiveStatus: 'lost',
      sweepAttempts: MAX_PRE_CLAIM_SWEEPS,
    });
    expect(docs.get(uploadPath('early'))?.archiveStatus).toBe('firebase');
    expect(docs.get(uploadPath('consent'))?.archiveStatus).toBe('failed');
    expect(docs.get(uploadPath('claimed'))?.archiveStatus).toBe('failed');
  });

  it('stops retrying once the wall-clock budget is spent', async () => {
    const seed: Record<string, Bag> = { ...runAndGroup };
    for (let i = 0; i < 10; i++) seed[uploadPath(`u${i}`)] = upload(`u${i}`);
    const { db } = makeFakeDb(seed);
    let t = NOW;
    const summary = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({
        now: () => {
          const v = t;
          t += PROJECT_RETRY_BUDGET_MS / 4;
          return v;
        },
      })
    );
    expect(summary.retried).toBeGreaterThan(0);
    expect(summary.retried).toBeLessThan(10);
  });

  it('counts a retry that throws as still stuck and keeps going', async () => {
    const { db } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('a')]: upload('a'),
      [uploadPath('b')]: upload('b'),
    });
    const deps = sweepDeps({
      archiveOne: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    const summary = await runSweepProjectUploadArchives(db as never, deps);
    expect(summary.stillStuck).toBe(2);
    expect(summary.phaseErrors).toEqual([]);
  });

  it('archives a stuck upload once through the real core, and a second sweep leaves it alone', async () => {
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('u1')]: upload('u1', {
        archiveStatus: 'failed',
        attemptCount: 1,
        uploadedAt: 1,
        lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
      }),
    });
    const core = coreDeps(db);
    const deps = sweepDeps({
      archiveOne: async (input) => {
        await archiveProjectUploadCore(core, input);
      },
    });
    await runSweepProjectUploadArchives(db as never, deps);
    expect(docs.get(uploadPath('u1'))?.archiveStatus).toBe('archived');
    expect(docs.get(uploadPath('u1'))?.storagePath).toBeUndefined();
    expect(core.deleteObject).toHaveBeenCalledWith(objectPath('u1'));

    const second = await runSweepProjectUploadArchives(db as never, deps);
    expect(second.retried).toBe(0);
    expect(core.uploadToDrive).toHaveBeenCalledTimes(1);
  });

  it('resumes from a recorded Drive copy instead of uploading a second one', async () => {
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('u1')]: upload('u1', {
        archiveStatus: 'failed',
        attemptCount: 1,
        uploadedAt: 1,
        driveFileId: 'drive-earlier',
        lastAttemptAt: NOW - 2 * PROJECT_RETRY_BASE_MS,
      }),
    });
    const core = coreDeps(db);
    await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({
        archiveOne: async (input) => {
          await archiveProjectUploadCore(core, input);
        },
      })
    );
    expect(core.uploadToDrive).not.toHaveBeenCalled();
    expect(docs.get(uploadPath('u1'))?.driveFileId).toBe('drive-earlier');
    expect(docs.get(uploadPath('u1'))?.archiveStatus).toBe('archived');
  });

  it('settles an upload at max attempts as lost without touching Drive', async () => {
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('u1')]: upload('u1', {
        archiveStatus: 'failed',
        attemptCount: MAX_ARCHIVE_ATTEMPTS,
        lastAttemptAt: NOW - PROJECT_RETRY_BASE_MS,
      }),
    });
    const core = coreDeps(db);
    await runSweepProjectUploadArchives(
      db as never,
      sweepDeps({
        archiveOne: async (input) => {
          await archiveProjectUploadCore(core, input);
        },
      })
    );
    expect(docs.get(uploadPath('u1'))?.archiveStatus).toBe('lost');
    expect(core.getAccessToken).not.toHaveBeenCalled();
    expect(core.uploadToDrive).not.toHaveBeenCalled();
  });

  it('queues uploads flagged for storage cleanup before the queue existed', async () => {
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('u1')]: {
        archiveStatus: 'archived',
        storageCleanupPending: true,
      },
      [uploadPath('u2')]: {
        archiveStatus: 'archived',
        storageCleanupPending: true,
      },
      ['sessions/s/submissions/x']: { storageCleanupPending: true },
    });
    const summary = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps()
    );
    expect(summary.cleanupQueued).toBe(2);
    expect(
      docs.get(`${CLEANUP_QUEUE_COLLECTION}/project__${RUN_ID}__g1__u1`)
    ).toEqual({
      kind: 'project',
      runId: RUN_ID,
      groupId: 'g1',
      uploadId: 'u1',
      attemptedAt: 0,
    });
    expect(
      docs.get(`${CLEANUP_QUEUE_COLLECTION}/${PROJECT_BACKFILL_CURSOR_DOC}`)
    ).toEqual({ after: '' });
  });

  it('saves the backfill cursor when a run has more flags than it pages through', async () => {
    const seed: Record<string, Bag> = { ...runAndGroup };
    const total = UPLOAD_PAGE_SIZE * 5 + 3;
    for (let i = 0; i < total; i++) {
      seed[uploadPath(`u${String(i).padStart(4, '0')}`)] = {
        storageCleanupPending: true,
      };
    }
    const { db, docs } = makeFakeDb(seed);
    await runSweepProjectUploadArchives(db as never, sweepDeps());
    const cursorPath = `${CLEANUP_QUEUE_COLLECTION}/${PROJECT_BACKFILL_CURSOR_DOC}`;
    expect(docs.get(cursorPath)?.after).not.toBe('');
    const second = await runSweepProjectUploadArchives(
      db as never,
      sweepDeps()
    );
    expect(second.cleanupQueued).toBe(3);
    expect(docs.get(cursorPath)).toEqual({ after: '' });
  });

  it('deletes week-old orphaned transit objects and clears the dead path of a lost upload', async () => {
    const old = NOW - ORPHAN_OBJECT_AGE_MS - 1;
    const { db, docs } = makeFakeDb({
      ...runAndGroup,
      [uploadPath('lost')]: upload('lost', {
        archiveStatus: 'lost',
        archiveError: 'drive quota',
      }),
      [uploadPath('live')]: upload('live', { uploadedAt: NOW - 1000 }),
      [uploadPath('done')]: { archiveStatus: 'archived' },
    });
    const deleted: string[] = [];
    const deps = sweepDeps({
      deleteObject: (name) => {
        deleted.push(name);
        return Promise.resolve();
      },
      listObjects: vi.fn(() =>
        Promise.resolve([
          { name: objectPath('lost'), createdAt: old },
          { name: objectPath('live'), createdAt: old },
          { name: objectPath('done'), createdAt: old },
          { name: objectPath('gone'), createdAt: old },
          { name: objectPath('young-gone'), createdAt: NOW - 1000 },
        ])
      ),
    });
    const summary = await runSweepProjectUploadArchives(db as never, deps);
    expect(deleted.sort()).toEqual(
      [objectPath('done'), objectPath('gone'), objectPath('lost')].sort()
    );
    expect(summary.pathsCleared).toBe(1);
    expect(docs.get(uploadPath('lost'))).toEqual({
      fileName: 'poster.pdf',
      contentType: 'application/pdf',
      uploadedAt: NOW - PROJECT_RETRY_BASE_MS,
      archiveStatus: 'lost',
      archiveError: 'drive quota',
    });
    expect(docs.has(uploadPath('gone'))).toBe(false);
  });

  it('records a phase error but still runs the later phases', async () => {
    const { db } = makeFakeDb({ ...runAndGroup });
    const broken = {
      ...db,
      collectionGroup: (name: string) => {
        const q = db.collectionGroup(name);
        return {
          ...q,
          where: (field: string, ...rest: unknown[]) =>
            field === 'archiveStatus'
              ? {
                  orderBy: () => ({
                    limit: () => ({
                      get: () => Promise.reject(new Error('index missing')),
                    }),
                  }),
                }
              : (q.where as (...a: unknown[]) => unknown)(field, ...rest),
        };
      },
    };
    const deps = sweepDeps({
      listObjects: vi.fn(() =>
        Promise.resolve([
          {
            name: objectPath('gone'),
            createdAt: NOW - ORPHAN_OBJECT_AGE_MS - 1,
          },
        ])
      ),
    });
    const summary = await runSweepProjectUploadArchives(broken as never, deps);
    expect(summary.phaseErrors).toHaveLength(1);
    expect(summary.phaseErrors[0]).toContain('retryStuckUploads');
    expect(summary.objectsDeleted).toBe(1);
  });
});
