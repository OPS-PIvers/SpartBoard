import { sanitizeDriveNameSegment } from './utils/driveNames';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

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

import * as admin from './firebaseAdmin';
import {
  archiveActivityWallMediaCore,
  buildArchiveFileName,
  headMatchesMime,
  buildDefaultWallArchiveDeps,
  buildDriveUrl,
  resolveDrivePermission,
  buildWallFolderPath,
  deleteDriveFile,
  effectiveArchiveStatus,
  hasActivityWallStoragePrefix,
  isAllowedMimeForType,
  isNeedsConsentError,
  maxBytesForType,
  resolveArchivableType,
  resolveFailedArchiveStatus,
  shouldArchiveSubmission,
  teacherUidFromSessionId,
  wallPostSharingAction,
  syncWallPostSharing,
  unshareDeletedWallPost,
  removeSharedDrivePermissions,
  HELD_FOR_REVIEW_PERMISSION,
  MAX_ARCHIVE_ATTEMPTS,
  SESSIONS_COLLECTION,
  CLEANUP_QUEUE_COLLECTION,
  STREAM_DOWNLOAD_THRESHOLD_BYTES,
  type WallArchiveDeps,
} from './activityWallArchive';
import {
  isOrphanedObject,
  isStuckSubmission,
  parseMediaObjectName,
  listBucketObjects,
  runSweepActivityWallArchives,
  MAX_STORAGE_PAGES,
  MAX_CLEANUP_RETRIES_PER_RUN,
  CLEANUP_BUDGET_MS,
  type StorageObject,
  STUCK_SUBMISSION_AGE_MS,
  MAX_STRAGGLERS_SCANNED_PER_RUN,
  CONSENT_RETRY_BACKOFF_MS,
} from './sweepActivityWallArchives';

const TEACHER_UID = 'teacher-1';
const ACTIVITY_ID = 'wall-abc123456';
const SESSION_ID = `${TEACHER_UID}_${ACTIVITY_ID}`;
const SUBMISSION_ID = 'sub-1';
const GOOD_PATH = `activity_wall_media/${SESSION_ID}/${SUBMISSION_ID}/photo.jpg`;
const NOW = 1_700_000_000_000;

type Bag = Record<string, unknown>;

const isDelete = (v: unknown) =>
  typeof v === 'object' && v !== null && '__delete' in (v as Bag);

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

interface SeedOptions {
  session?: Bag | null;
  submission?: Bag | null;
}

function makeStubDb(seed: SeedOptions) {
  const session = seed.session === undefined ? {} : seed.session;
  const submission: Bag | null =
    seed.submission === undefined ? null : seed.submission;
  const state = submission ? { ...submission } : null;
  let gone = false;
  const writes: Bag[] = [];
  const submissionRef = {
    id: SUBMISSION_ID,
    get: () =>
      Promise.resolve({
        exists: state !== null && !gone,
        data: () => (gone ? undefined : (state ?? undefined)),
      }),
    set: (data: Bag) => {
      writes.push(data);
      if (state && !gone) mergeInto(state, data);
      return Promise.resolve();
    },
  };
  const sessionRef = {
    id: SESSION_ID,
    get: () =>
      Promise.resolve({
        exists: session !== null,
        data: () => session ?? undefined,
      }),
    collection: () => ({ doc: () => submissionRef }),
  };
  let chain: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (name: string) => {
      if (name !== 'activity_wall_sessions') {
        throw new Error(`Unexpected collection ${name}`);
      }
      return { doc: () => sessionRef };
    },
    runTransaction: <T>(
      fn: (tx: {
        get: (ref: typeof submissionRef) => Promise<unknown>;
        set: (ref: typeof submissionRef, data: Bag) => void;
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
  return {
    db,
    writes,
    state,
    deleteSubmission: () => {
      gone = true;
    },
  };
}

function headFor(mimeType: string): Buffer {
  if (mimeType.startsWith('video/')) return Buffer.from('\0\0\0\x18ftypmp42');
  if (mimeType === 'application/pdf') return Buffer.from('%PDF-1.7');
  if (mimeType.startsWith('application/')) return Buffer.from('PK\x03\x04');
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
}

function makeDeps(
  db: unknown,
  overrides: Partial<WallArchiveDeps> = {}
): WallArchiveDeps {
  const deps: WallArchiveDeps = {
    db: db as WallArchiveDeps['db'],
    statObject: vi.fn(() =>
      Promise.resolve({ size: 2048, contentType: 'image/jpeg' })
    ),
    downloadObject: vi.fn(() => Promise.resolve(Buffer.from('bytes'))),
    downloadObjectToTempFile: vi.fn(() => Promise.resolve('/tmp/media.bin')),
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
    readObjectHead: vi.fn(async (storagePath: string) =>
      headFor((await deps.statObject(storagePath))?.contentType ?? '')
    ),
    ...overrides,
  };
  return deps;
}

function baseSeed(overrides: SeedOptions = {}): SeedOptions {
  return {
    session: {
      teacherUid: TEACHER_UID,
      title: 'Field Trip Photos',
      driveVisibility: 'domain',
      ...(overrides.session ?? {}),
    },
    submission: {
      type: 'photo',
      storagePath: GOOD_PATH,
      archiveStatus: 'firebase',
      submittedAt: NOW - 60_000,
      ...(overrides.submission ?? {}),
    },
  };
}

const call = (deps: WallArchiveDeps) =>
  archiveActivityWallMediaCore(deps, {
    sessionId: SESSION_ID,
    submissionId: SUBMISSION_ID,
  });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('pure helpers', () => {
  it('accepts only in-wall storage paths', () => {
    expect(
      hasActivityWallStoragePrefix(GOOD_PATH, SESSION_ID, SUBMISSION_ID)
    ).toBe(true);
    expect(
      hasActivityWallStoragePrefix(
        `activity_wall_photos/${SESSION_ID}/${SUBMISSION_ID}.jpg`,
        SESSION_ID,
        SUBMISSION_ID
      )
    ).toBe(true);
    expect(
      hasActivityWallStoragePrefix(
        `activity_wall_media/other-session/${SUBMISSION_ID}/a.jpg`,
        SESSION_ID,
        SUBMISSION_ID
      )
    ).toBe(false);
    expect(
      hasActivityWallStoragePrefix(
        `activity_wall_media/${SESSION_ID}/${SUBMISSION_ID}/../x.jpg`,
        SESSION_ID,
        SUBMISSION_ID
      )
    ).toBe(false);
  });

  it('derives the teacher uid from the session id', () => {
    expect(teacherUidFromSessionId(SESSION_ID)).toBe(TEACHER_UID);
    expect(teacherUidFromSessionId('nounderscore')).toBe('');
  });

  it('maps types to caps, MIME allowlists and Drive URLs', () => {
    expect(resolveArchivableType('video', '')).toBe('video');
    expect(resolveArchivableType(undefined, '')).toBe('photo');
    expect(resolveArchivableType('text', 'text/plain')).toBeNull();
    expect(maxBytesForType('video')).toBe(200 * 1024 * 1024);
    expect(isAllowedMimeForType('file', 'application/pdf')).toBe(true);
    expect(isAllowedMimeForType('file', 'image/jpeg')).toBe(false);
    expect(buildDriveUrl('photo', 'abc')).toBe(
      'https://drive.google.com/thumbnail?id=abc&sz=w2000'
    );
    expect(buildDriveUrl('video', 'abc')).toBe(
      'https://drive.google.com/file/d/abc/preview'
    );
    expect(buildDriveUrl('file', 'abc')).toBe(
      'https://drive.google.com/file/d/abc/view'
    );
  });

  it('defaults an absent driveVisibility to a domain permission', () => {
    expect(resolveDrivePermission(undefined, 'teacher@school.org')).toEqual({
      permission: {
        type: 'domain',
        domain: 'school.org',
        role: 'reader',
        allowFileDiscovery: false,
      },
      value: 'domain',
    });
    expect(resolveDrivePermission('anyone', null)).toEqual({
      permission: { type: 'anyone', role: 'reader' },
      value: 'anyone',
    });
    expect(() => resolveDrivePermission('domain', null)).toThrow();
  });

  it('adds no permission for a domain share on a public webmail domain', () => {
    expect(resolveDrivePermission(undefined, 'teacher@gmail.com')).toEqual({
      permission: null,
      value: 'private',
    });
    expect(resolveDrivePermission(undefined, 'teacher@Outlook.com')).toEqual({
      permission: null,
      value: 'private',
    });
  });

  it('builds folder path and file name', () => {
    expect(buildWallFolderPath('Field Trip', SESSION_ID)).toBe(
      'Activity Walls/Field Trip (wall-abc)'
    );
    expect(
      buildArchiveFileName(SUBMISSION_ID, 'my photo.jpg', 'image/jpeg')
    ).toBe('my photo.jpg');
    expect(buildArchiveFileName(SUBMISSION_ID, undefined, 'image/png')).toBe(
      'sub-1.png'
    );
  });

  it('keeps the extension and whole characters when a long student file name is capped', () => {
    const name = buildArchiveFileName(
      SUBMISSION_ID,
      `${'a'.repeat(58)}\u{1F600}${'b'.repeat(20)}.jpg`,
      'image/jpeg'
    );
    expect(name.endsWith('.jpg')).toBe(true);
    expect(Array.from(name).length).toBeLessThanOrEqual(60);
    expect(name).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
    );
  });

  it('gives an archived file the extension of its validated type', () => {
    const pdf = 'application/pdf';
    expect(buildArchiveFileName(SUBMISSION_ID, 'slip.pdf.exe', pdf)).toBe(
      'slip.pdf'
    );
    expect(buildArchiveFileName(SUBMISSION_ID, 'slip.exe', pdf)).toBe(
      'slip.pdf'
    );
    expect(buildArchiveFileName(SUBMISSION_ID, 'notes', pdf)).toBe('notes.pdf');
    expect(
      buildArchiveFileName(SUBMISSION_ID, 'Photo.JPEG', 'image/jpeg')
    ).toBe('Photo.JPEG');
    expect(buildArchiveFileName(SUBMISSION_ID, 'old.exe', '')).toBe('old.jpg');
    expect(buildArchiveFileName(SUBMISSION_ID, 'a\u202Efdp.exe', pdf)).toBe(
      'afdp.pdf'
    );
    expect(
      buildArchiveFileName(SUBMISSION_ID, 'deck.key', 'application/x-other')
    ).toBe('deck.key');
  });

  it('matches file heads by family', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const exe = Buffer.from('MZ\x90\0');
    expect(headMatchesMime(jpeg, 'image/png')).toBe(true);
    expect(headMatchesMime(jpeg, '')).toBe(true);
    expect(headMatchesMime(exe, '')).toBe(false);
    expect(headMatchesMime(exe, 'image/jpeg')).toBe(false);
    expect(
      headMatchesMime(Buffer.from('junk\n%PDF-1.4'), 'application/pdf')
    ).toBe(true);
    expect(headMatchesMime(exe, 'application/pdf')).toBe(false);
    expect(
      headMatchesMime(
        Buffer.from('PK\x03\x04'),
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      )
    ).toBe(true);
    expect(
      headMatchesMime(Buffer.from('\0\0\0\x18ftypisom'), 'video/mp4')
    ).toBe(true);
    expect(
      headMatchesMime(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm')
    ).toBe(true);
    expect(headMatchesMime(exe, 'video/mp4')).toBe(false);
  });

  it('keeps the folder-name cap in UTF-16 units so existing Drive folders still match', () => {
    const title = `${'\u{1F600}'.repeat(10)}${'a'.repeat(60)}`;
    expect(sanitizeDriveNameSegment(title)).toBe(title.slice(0, 60));
  });

  it('treats a storagePath with no status as firebase', () => {
    expect(effectiveArchiveStatus({ storagePath: GOOD_PATH })).toBe('firebase');
    expect(effectiveArchiveStatus({ archiveStatus: 'archived' })).toBe(
      'archived'
    );
    expect(effectiveArchiveStatus({})).toBeNull();
    expect(shouldArchiveSubmission({ storagePath: GOOD_PATH })).toBe(true);
    expect(
      shouldArchiveSubmission({
        storagePath: GOOD_PATH,
        archiveStatus: 'archived',
      })
    ).toBe(false);
  });

  it('settles at lost only on the attempt ceiling or an unrecoverable error', () => {
    expect(resolveFailedArchiveStatus(1, false)).toBe('failed');
    expect(resolveFailedArchiveStatus(1, true)).toBe('lost');
    expect(resolveFailedArchiveStatus(MAX_ARCHIVE_ATTEMPTS, false)).toBe(
      'lost'
    );
  });

  it('recognizes the needs-consent refresh failure', () => {
    expect(isNeedsConsentError({ details: { reason: 'needs-consent' } })).toBe(
      true
    );
    expect(isNeedsConsentError(new Error('boom'))).toBe(false);
  });
});

describe('buildDefaultWallArchiveDeps getUserEmail', () => {
  it('returns the email only when the auth record has it verified', async () => {
    const getUser = vi.fn().mockResolvedValue({
      email: 'teacher@school.org',
      emailVerified: true,
    });
    vi.mocked(admin.auth).mockReturnValue({
      getUser,
    } as unknown as ReturnType<typeof admin.auth>);
    const deps = buildDefaultWallArchiveDeps();
    await expect(deps.getUserEmail(TEACHER_UID)).resolves.toBe(
      'teacher@school.org'
    );
  });

  it('returns null for an unverified email instead of trusting it', async () => {
    const getUser = vi.fn().mockResolvedValue({
      email: 'teacher@school.org',
      emailVerified: false,
    });
    vi.mocked(admin.auth).mockReturnValue({
      getUser,
    } as unknown as ReturnType<typeof admin.auth>);
    const deps = buildDefaultWallArchiveDeps();
    await expect(deps.getUserEmail(TEACHER_UID)).resolves.toBeNull();
  });
});

describe('archiveActivityWallMediaCore', () => {
  it('archives with a domain permission and deletes the transit object', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const deps = makeDeps(db);
    const result = await call(deps);

    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.setDrivePermission).toHaveBeenCalledWith('token', 'drive-1', {
      type: 'domain',
      domain: 'school.org',
      role: 'reader',
      allowFileDiscovery: false,
    });
    expect(deps.uploadToDrive).toHaveBeenCalledWith(
      'token',
      expect.any(Buffer),
      'image/jpeg',
      'sub-1.jpg',
      'Activity Walls/Field Trip Photos (wall-abc)'
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(state?.archiveStatus).toBe('archived');
    expect(state?.content).toBe(
      'https://drive.google.com/thumbnail?id=drive-1&sz=w2000'
    );
    expect(state?.storagePath).toBeUndefined();
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
  });

  it('uses an anyone permission when the wall allows guests', async () => {
    const { db } = makeStubDb(
      baseSeed({ session: { driveVisibility: 'anyone' } })
    );
    const deps = makeDeps(db);
    await call(deps);
    expect(deps.setDrivePermission).toHaveBeenCalledWith('token', 'drive-1', {
      type: 'anyone',
      role: 'reader',
    });
  });

  it('streams anything over the buffering threshold', async () => {
    const { db } = makeStubDb(
      baseSeed({ submission: { type: 'video', mimeType: 'video/mp4' } })
    );
    const deps = makeDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({
          size: STREAM_DOWNLOAD_THRESHOLD_BYTES + 1,
          contentType: 'video/mp4',
        })
      ),
    });
    const result = await call(deps);
    expect(result.driveFileId).toBe('drive-big');
    expect(deps.downloadObject).not.toHaveBeenCalled();
    expect(deps.uploadFileToDrive).toHaveBeenCalled();
    expect(deps.discardTempFile).toHaveBeenCalledWith('/tmp/media.bin');
  });

  it('records needs-consent without burning an attempt', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const consentError = Object.assign(new Error('needs-consent: no token'), {
      details: { reason: 'needs-consent' },
    });
    const deps = makeDeps(db, {
      getAccessToken: vi.fn(() => Promise.reject(consentError)),
    });
    await expect(call(deps)).rejects.toThrow();
    expect(state?.archiveStatus).toBe('failed');
    expect(state?.archiveError).toBe('needs-consent');
    expect(state?.attemptCount).toBe(0);
  });

  it('settles at lost on the fifth failed attempt', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'failed',
          attemptCount: MAX_ARCHIVE_ATTEMPTS - 1,
        },
      })
    );
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => Promise.reject(new Error('drive down'))),
    });
    await expect(call(deps)).rejects.toThrow('drive down');
    expect(state?.attemptCount).toBe(MAX_ARCHIVE_ATTEMPTS);
    expect(state?.archiveStatus).toBe('lost');
  });

  it('settles a resume attempt at lost once the attempt ceiling is reached', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'failed',
          attemptCount: MAX_ARCHIVE_ATTEMPTS - 1,
          driveFileId: 'drive-existing',
        },
      })
    );
    const deps = makeDeps(db, {
      setDrivePermission: vi.fn(() => Promise.reject(new Error('drive 500'))),
    });
    await expect(call(deps)).rejects.toThrow('drive 500');
    expect(state?.attemptCount).toBe(MAX_ARCHIVE_ATTEMPTS);
    expect(state?.archiveStatus).toBe('lost');
    expect(state?.driveFileId).toBe('drive-existing');
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('caps a resumable submission before resuming it again', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'failed',
          attemptCount: MAX_ARCHIVE_ATTEMPTS,
          driveFileId: 'drive-existing',
        },
      })
    );
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result.archiveStatus).toBe('skipped');
    expect(state?.archiveStatus).toBe('lost');
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('never resumes a submission already marked lost', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'lost',
          driveFileId: 'drive-existing',
        },
      })
    );
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result.archiveStatus).toBe('skipped');
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(state?.archiveStatus).toBe('lost');
  });

  it('marks the submission unrecoverable when it exceeds the size limit', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({ size: 999_999_999, contentType: 'image/jpeg' })
      ),
    });
    await expect(call(deps)).rejects.toThrow();
    expect(state?.archiveStatus).toBe('lost');
    expect(state?.attemptCount).toBe(1);
  });

  it('refuses an object whose bytes do not match its declared type', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: { type: 'file', fileName: 'slip.pdf.exe' },
      })
    );
    const deps = makeDeps(db, {
      statObject: vi.fn(() =>
        Promise.resolve({ size: 2048, contentType: 'application/pdf' })
      ),
      readObjectHead: vi.fn(() => Promise.resolve(Buffer.from('MZ\x90\0'))),
    });
    await expect(call(deps)).rejects.toThrow(
      'File content does not match its type.'
    );
    expect(state?.archiveStatus).toBe('lost');
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.getAccessToken).not.toHaveBeenCalled();
  });

  it('gives up immediately when the transit object is gone', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      statObject: vi.fn(() => Promise.resolve(null)),
    });
    await expect(call(deps)).rejects.toThrow();
    expect(state?.archiveStatus).toBe('lost');
    expect(state?.attemptCount).toBe(1);
  });

  it('no-ops while another run owns the claim', async () => {
    const { db } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'syncing',
          archiveStartedAt: NOW - 1000,
        },
      })
    );
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result).toEqual({ archiveStatus: 'syncing' });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });

  it('finalizes instead of re-uploading when a prior attempt already reached Drive', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'failed',
          driveFileId: 'drive-orphaned',
          attemptCount: 2,
        },
      })
    );
    const deps = makeDeps(db);
    const result = await call(deps);

    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-orphaned',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.setDrivePermission).toHaveBeenCalledWith(
      'token',
      'drive-orphaned',
      {
        type: 'domain',
        domain: 'school.org',
        role: 'reader',
        allowFileDiscovery: false,
      }
    );
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(state?.archiveStatus).toBe('archived');
    expect(state?.driveFileId).toBe('drive-orphaned');
    expect(state?.content).toBe(
      'https://drive.google.com/thumbnail?id=drive-orphaned&sz=w2000'
    );
    expect(state?.storagePath).toBeUndefined();
    expect(deps.deleteDriveFile).not.toHaveBeenCalled();
  });

  it('uploads fresh instead of sharing a client-written driveFileId', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'firebase',
          driveFileId: 'someone-elses-file',
        },
      })
    );
    const deps = makeDeps(db, {
      isRecordedDriveUpload: vi.fn(() => Promise.resolve(false)),
    });
    const result = await call(deps);

    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-1',
    });
    expect(deps.uploadToDrive).toHaveBeenCalled();
    expect(deps.recordDriveUpload).toHaveBeenCalledWith(
      `activity_wall_sessions/${SESSION_ID}/submissions/${SUBMISSION_ID}`,
      'drive-1'
    );
    const touched = [
      ...vi.mocked(deps.setDrivePermission).mock.calls.map((c) => c[1]),
      ...vi.mocked(deps.deleteDriveFile).mock.calls.map((c) => c[1]),
    ];
    expect(touched).not.toContain('someone-elses-file');
    expect(state?.driveFileId).toBe('drive-1');
  });

  it('never deletes a client-written driveFileId when the submission is deleted mid-archive', async () => {
    const { db, deleteSubmission } = makeStubDb(
      baseSeed({
        submission: {
          archiveStatus: 'syncing',
          archiveStartedAt: 0,
          driveFileId: 'someone-elses-file',
        },
      })
    );
    const deps = makeDeps(db, {
      isRecordedDriveUpload: vi.fn(() => Promise.resolve(false)),
      uploadToDrive: vi.fn(() => {
        deleteSubmission();
        return Promise.resolve({ id: 'drive-1' });
      }),
    });
    expect(await call(deps)).toEqual({ archiveStatus: 'skipped' });
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-1');
    expect(deps.deleteDriveFile).not.toHaveBeenCalledWith(
      'token',
      'someone-elses-file'
    );
  });

  it('removes a fresh upload it could not record', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      recordDriveUpload: vi.fn(() => Promise.reject(new Error('db down'))),
    });
    await expect(call(deps)).rejects.toThrow('db down');
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-1');
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(state?.driveFileId).toBeUndefined();
  });

  it('treats a failed record lookup as untrusted', async () => {
    const { db } = makeStubDb(
      baseSeed({
        submission: { archiveStatus: 'failed', driveFileId: 'drive-old' },
      })
    );
    const deps = makeDeps(db, {
      isRecordedDriveUpload: vi.fn(() => Promise.reject(new Error('down'))),
    });
    await call(deps);
    expect(deps.uploadToDrive).toHaveBeenCalled();
    expect(deps.setDrivePermission).not.toHaveBeenCalledWith(
      'token',
      'drive-old',
      expect.anything()
    );
  });

  it('does not recreate a submission deleted while the upload ran', async () => {
    const { db, writes, deleteSubmission } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        deleteSubmission();
        return Promise.resolve({ id: 'drive-1' });
      }),
    });
    const result = await call(deps);

    expect(result).toEqual({ archiveStatus: 'skipped' });
    expect(writes.some((w) => w.archiveStatus === 'archived')).toBe(false);
    expect(deps.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(deps.deleteDriveFile).toHaveBeenCalledWith('token', 'drive-1');
  });

  it('still skips when deleting the orphaned Drive file fails', async () => {
    const { db, deleteSubmission } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        deleteSubmission();
        return Promise.resolve({ id: 'drive-1' });
      }),
      deleteDriveFile: vi.fn(() => Promise.reject(new Error('drive 500'))),
    });
    expect(await call(deps)).toEqual({ archiveStatus: 'skipped' });
    expect(deps.deleteDriveFile).toHaveBeenCalled();
  });

  it('does not recreate a deleted submission when the upload fails', async () => {
    const { db, writes, deleteSubmission } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      uploadToDrive: vi.fn(() => {
        deleteSubmission();
        return Promise.reject(new Error('drive down'));
      }),
    });
    await expect(call(deps)).rejects.toThrow();
    expect(writes.some((w) => w.archiveStatus === 'failed')).toBe(false);
  });

  it('ignores a client-writable session.teacherUid and derives it from the sessionId', async () => {
    const { db } = makeStubDb(
      baseSeed({ session: { teacherUid: 'attacker-uid' } })
    );
    const deps = makeDeps(db);
    await call(deps);
    expect(deps.getAccessToken).toHaveBeenCalledWith(TEACHER_UID);
  });

  it('writes a private permission for a domain share to a public webmail domain', async () => {
    const { db, state } = makeStubDb(baseSeed());
    const deps = makeDeps(db, {
      getUserEmail: vi.fn(() => Promise.resolve('teacher@gmail.com')),
    });
    await call(deps);
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(state?.drivePermission).toBe('private');
  });

  it('returns the existing Drive id when already archived', async () => {
    const { db } = makeStubDb(
      baseSeed({
        submission: { archiveStatus: 'archived', driveFileId: 'drive-old' },
      })
    );
    const deps = makeDeps(db);
    const result = await call(deps);
    expect(result).toEqual({
      archiveStatus: 'archived',
      driveFileId: 'drive-old',
    });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
  });
});

describe('sweepActivityWallArchives', () => {
  it('classifies stuck submissions and orphaned objects', () => {
    expect(
      isStuckSubmission({ submittedAt: NOW - STUCK_SUBMISSION_AGE_MS }, NOW)
    ).toBe(true);
    expect(isStuckSubmission({ submittedAt: NOW - 1000 }, NOW)).toBe(false);
    expect(isStuckSubmission({}, NOW)).toBe(false);
    expect(parseMediaObjectName(GOOD_PATH)).toEqual({
      sessionId: SESSION_ID,
      submissionId: SUBMISSION_ID,
    });
    expect(
      parseMediaObjectName(
        `activity_wall_photos/${SESSION_ID}/${SUBMISSION_ID}.jpg`
      )
    ).toEqual({ sessionId: SESSION_ID, submissionId: SUBMISSION_ID });
    expect(parseMediaObjectName('other/thing.jpg')).toBeNull();
    const old = NOW - 8 * 24 * 60 * 60 * 1000;
    expect(isOrphanedObject(null, GOOD_PATH, old, NOW)).toBe(true);
    expect(
      isOrphanedObject({ archiveStatus: 'lost' }, GOOD_PATH, old, NOW)
    ).toBe(true);
    expect(
      isOrphanedObject(
        { archiveStatus: 'firebase', storagePath: GOOD_PATH },
        GOOD_PATH,
        old,
        NOW
      )
    ).toBe(false);
    expect(isOrphanedObject(null, GOOD_PATH, NOW - 1000, NOW)).toBe(false);
  });

  it('deletes a 7-day-old orphan and marks its submission lost', async () => {
    const submissionState: Bag = {
      archiveStatus: 'lost',
      storagePath: GOOD_PATH,
    };
    const submissionRef = {
      get: () => Promise.resolve({ exists: true, data: () => submissionState }),
      set: (data: Bag) => {
        mergeInto(submissionState, data);
        return Promise.resolve();
      },
    };
    const db = {
      collectionGroup: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              get: () => Promise.resolve({ empty: true, size: 0, docs: [] }),
            }),
          }),
          limit: () => ({
            get: () => Promise.resolve({ empty: true, size: 0, docs: [] }),
          }),
        }),
      }),
      collection: () => ({
        doc: () => ({
          get: () => Promise.resolve({ data: () => undefined }),
          collection: () => ({ doc: () => submissionRef }),
        }),
      }),
    };
    const deleteObject = vi.fn(() => Promise.resolve());
    const summary = await runSweepActivityWallArchives(db as never, {
      archiveOne: vi.fn(() => Promise.resolve()),
      listObjects: vi.fn((prefix: string) =>
        Promise.resolve(
          prefix.startsWith('activity_wall_media')
            ? [
                {
                  name: GOOD_PATH,
                  createdAt: NOW - 8 * 24 * 60 * 60 * 1000,
                },
              ]
            : []
        )
      ),
      deleteObject,
      now: () => NOW,
    });

    expect(deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(summary.objectsDeleted).toBe(1);
    expect(summary.markedLost).toBe(1);
    expect(submissionState.archiveStatus).toBe('lost');
    expect(submissionState.storagePath).toBeUndefined();
  });

  const FAILING = 250;
  function makeCleanupDb(
    total: number,
    opts: {
      queued?: boolean;
      queuedCount?: number;
      invalid?: number;
      legacyEmpty?: boolean;
      stragglersError?: boolean;
    } = {}
  ) {
    const state = new Map<
      string,
      { pending: boolean; attemptedAt: number | undefined }
    >();
    const ids = Array.from({ length: total }, (_, i) => `sub-${i}`);
    ids.forEach((id, i) => {
      const queuedAlready =
        opts.queuedCount !== undefined
          ? i < opts.queuedCount
          : opts.queued !== false;
      state.set(id, {
        pending: true,
        attemptedAt: queuedAlready
          ? opts.queuedCount !== undefined
            ? NOW
            : 0
          : undefined,
      });
    });
    const cursor: { after?: string } = {};
    const empty = { empty: true, size: 0, docs: [] };
    const subDocRef = (id: string) => ({
      id,
      path: `${SESSIONS_COLLECTION}/${SESSION_ID}/submissions/${id}`,
      parent: {
        parent: { id: SESSION_ID, parent: { id: SESSIONS_COLLECTION } },
      },
      firestore: db,
    });
    const page = (docs: unknown[]) => ({
      empty: !docs.length,
      size: docs.length,
      docs,
    });
    const db: Record<string, unknown> = {
      doc: (path: string) => ({
        get: () =>
          Promise.resolve({
            exists: true,
            id: path.split('/').pop(),
            ref: { path },
          }),
      }),
      collectionGroup: () => ({
        where: (field: string) => ({
          limit: (n: number) => {
            const at = (after?: { id: string }) => {
              const pending = ids.filter((id) => state.get(id)?.pending);
              const from = after ? pending.indexOf(after.id) + 1 : 0;
              const docs = (opts.legacyEmpty ? [] : pending)
                .slice(from, from + n)
                .map((id) => ({ id, ref: subDocRef(id) }));
              return { get: () => Promise.resolve(page(docs)) };
            };
            return { ...at(), startAfter: at };
          },
          orderBy: () => ({
            limit: () => ({
              get: () =>
                field === 'archiveStatus' && opts.stragglersError
                  ? Promise.reject(new Error('query failed'))
                  : Promise.resolve(empty),
            }),
          }),
        }),
      }),
      collection: (name: string) => {
        if (name === CLEANUP_QUEUE_COLLECTION) {
          return {
            doc: (docId: string) => ({
              get: () => Promise.resolve({ data: () => cursor }),
              set: (data: { after: string }) => {
                cursor.after = data.after;
                return Promise.resolve();
              },
              create: (data: { attemptedAt: number }) => {
                const id = docId.split('__')[1] ?? '';
                const entry = state.get(id);
                if (!entry || entry.attemptedAt !== undefined) {
                  return Promise.reject(new Error('exists'));
                }
                entry.attemptedAt = data.attemptedAt;
                return Promise.resolve();
              },
            }),
            orderBy: () => ({
              endBefore: (before: number) => ({
                limit: (n: number) => ({
                  get: () => {
                    const docs = ids
                      .filter((id) => {
                        const e = state.get(id);
                        return (
                          e?.attemptedAt !== undefined && e.attemptedAt < before
                        );
                      })
                      .sort(
                        (x, y) =>
                          (state.get(x)?.attemptedAt ?? 0) -
                          (state.get(y)?.attemptedAt ?? 0)
                      )
                      .slice(0, n)
                      .map((id) => ({
                        data: () =>
                          Number(id.slice(4)) < (opts.invalid ?? 0)
                            ? {}
                            : { sessionId: SESSION_ID, submissionId: id },
                        ref: {
                          delete: () => {
                            const e = state.get(id);
                            if (e) e.attemptedAt = undefined;
                            return Promise.resolve();
                          },
                          set: (data: { attemptedAt: number }) => {
                            const e = state.get(id);
                            if (e) e.attemptedAt = data.attemptedAt;
                            return Promise.resolve();
                          },
                        },
                      }));
                    return Promise.resolve(page(docs));
                  },
                }),
              }),
            }),
          };
        }
        return {
          doc: () => ({
            collection: () => ({
              doc: (id: string) => ({
                get: () => Promise.resolve({ exists: false }),
                update: () => {
                  const e = state.get(id);
                  if (e) e.pending = false;
                  return Promise.resolve();
                },
              }),
            }),
          }),
        };
      },
    };
    const deps = (
      now: () => number,
      overrides: Partial<{
        listObjects: (prefix: string) => Promise<StorageObject[]>;
      }> = {}
    ) => ({
      archiveOne: vi.fn(() => Promise.resolve()),
      listObjects: vi.fn((prefix: string) => {
        if (overrides.listObjects) return overrides.listObjects(prefix);
        const n = Number(/sub-(\d+)/.exec(prefix)?.[1] ?? -1);
        return n >= 0 && n < FAILING
          ? Promise.reject(new Error('storage down'))
          : Promise.resolve([]);
      }),
      deleteObject: vi.fn(() => Promise.resolve()),
      now,
    });
    return { state, db, deps };
  }

  it('retries a pending storage cleanup and clears the flag and queue entry on success', async () => {
    const { state, db, deps } = makeCleanupDb(1);
    const d = deps(() => NOW, {
      listObjects: (prefix) =>
        Promise.resolve(
          prefix === `activity_wall_media/${SESSION_ID}/sub-0/`
            ? [{ name: GOOD_PATH, createdAt: NOW }]
            : []
        ),
    });
    const summary = await runSweepActivityWallArchives(db as never, d);
    expect(d.deleteObject).toHaveBeenCalledWith(GOOD_PATH);
    expect(summary.cleanupRetried).toBe(1);
    expect(summary.cleanupCleared).toBe(1);
    expect(state.get('sub-0')).toEqual({
      pending: false,
      attemptedAt: undefined,
    });
  });

  it('clears a legacy-prefix submission cleanup', async () => {
    const legacyPath = `activity_wall_photos/${SESSION_ID}/sub-0.jpg`;
    const { db, deps } = makeCleanupDb(1);
    const d = deps(() => NOW, {
      listObjects: (prefix) =>
        Promise.resolve(
          prefix === `activity_wall_photos/${SESSION_ID}/`
            ? [{ name: legacyPath, createdAt: NOW }]
            : []
        ),
    });
    const summary = await runSweepActivityWallArchives(db as never, d);
    expect(d.deleteObject).toHaveBeenCalledWith(legacyPath);
    expect(summary.cleanupCleared).toBe(1);
  });

  it('retries a queued project upload cleanup under its own prefix', async () => {
    const PROJECT_PATH = 'project_uploads/t_p/g1/u1/poster.pdf';
    const empty = { empty: true, size: 0, docs: [] };
    const queueEntry = {
      kind: 'project',
      runId: 't_p',
      groupId: 'g1',
      uploadId: 'u1',
      attemptedAt: 0,
    };
    let queuedLeft = true;
    const updatedPaths: string[] = [];
    const docPath = (path: string): Record<string, unknown> => ({
      get: () => Promise.resolve({ data: () => ({}) }),
      set: () => Promise.resolve(),
      update: () => {
        updatedPaths.push(path);
        return Promise.resolve();
      },
      collection: (c: string) => ({
        doc: (id: string) => docPath(`${path}/${c}/${id}`),
      }),
    });
    const db = {
      collectionGroup: () => ({
        where: () => ({
          limit: () => ({ get: () => Promise.resolve(empty) }),
          orderBy: () => ({
            limit: () => ({ get: () => Promise.resolve(empty) }),
          }),
        }),
      }),
      collection: (name: string) => {
        if (name !== CLEANUP_QUEUE_COLLECTION) {
          return { doc: (id: string) => docPath(`${name}/${id}`) };
        }
        return {
          doc: () => docPath(name),
          orderBy: () => ({
            endBefore: () => ({
              limit: () => ({
                get: () => {
                  const docs = queuedLeft
                    ? [
                        {
                          data: () => queueEntry,
                          ref: {
                            delete: () => {
                              queuedLeft = false;
                              return Promise.resolve();
                            },
                            set: () => Promise.resolve(),
                          },
                        },
                      ]
                    : [];
                  return Promise.resolve({
                    empty: !docs.length,
                    size: docs.length,
                    docs,
                  });
                },
              }),
            }),
          }),
        };
      },
    };
    const d = {
      archiveOne: vi.fn(() => Promise.resolve()),
      listObjects: vi.fn((prefix: string) =>
        Promise.resolve(
          prefix === 'project_uploads/t_p/g1/u1/'
            ? [{ name: PROJECT_PATH, createdAt: NOW }]
            : []
        )
      ),
      deleteObject: vi.fn(() => Promise.resolve()),
      now: () => NOW,
    };

    const summary = await runSweepActivityWallArchives(db as never, d);

    expect(d.deleteObject).toHaveBeenCalledWith(PROJECT_PATH);
    expect(summary.cleanupCleared).toBe(1);
    expect(queuedLeft).toBe(false);
    expect(updatedPaths).toEqual(['project_runs/t_p/groups/g1/uploads/u1']);
  });

  describe('storage cleanup retries', () => {
    it('retries a later doc within two runs despite more failing docs than the cap', async () => {
      const { state, db, deps } = makeCleanupDb(300);
      const first = await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW)
      );
      expect(first.cleanupRetried).toBe(MAX_CLEANUP_RETRIES_PER_RUN);
      expect(state.get('sub-299')?.pending).toBe(true);
      const second = await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW + 3_600_000)
      );
      expect(second.cleanupRetried).toBe(MAX_CLEANUP_RETRIES_PER_RUN);
      expect(state.get('sub-299')?.pending).toBe(false);
    });

    it('enqueues legacy flags that have no queue entry so they are retried', async () => {
      const { state, db, deps } = makeCleanupDb(5, { queued: false });
      const summary = await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW)
      );
      expect(summary.cleanupRetried).toBe(5);
      for (const entry of state.values()) expect(entry.attemptedAt).toBe(NOW);
    });

    it('backfills later legacy flags when the first 500 stay unqueueable', async () => {
      const { state, db, deps } = makeCleanupDb(700, { queuedCount: 500 });
      await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW)
      );
      expect(state.get('sub-650')?.pending).toBe(true);
      await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW)
      );
      expect(state.get('sub-650')?.pending).toBe(false);
      expect(state.get('sub-699')?.pending).toBe(false);
    });

    it('never exceeds the per-run cap within a page', async () => {
      const { db, deps } = makeCleanupDb(299, { invalid: 5 });
      const summary = await runSweepActivityWallArchives(
        db as never,
        deps(() => NOW)
      );
      expect(summary.cleanupRetried).toBe(MAX_CLEANUP_RETRIES_PER_RUN);
    });

    it('stops retrying once the wall-clock budget is spent', async () => {
      const { db, deps } = makeCleanupDb(10, { legacyEmpty: true });
      let t = NOW;
      const summary = await runSweepActivityWallArchives(
        db as never,
        deps(() => {
          const v = t;
          t += CLEANUP_BUDGET_MS / 2;
          return v;
        })
      );
      expect(summary.cleanupRetried).toBeLessThan(10);
    });
  });

  it('retries a stuck failed doc and a stale syncing doc, skips a fresh one', async () => {
    function makeDocSnap(id: string, data: Bag) {
      return {
        id,
        ref: {
          path: `${SESSIONS_COLLECTION}/${SESSION_ID}/submissions/${id}`,
          update: vi.fn(() => Promise.resolve()),
          parent: {
            parent: {
              id: SESSION_ID,
              parent: { id: SESSIONS_COLLECTION },
            },
          },
        },
        data: () => data,
      };
    }
    const stuckFailed = makeDocSnap('sub-stuck', {
      storagePath: `activity_wall_media/${SESSION_ID}/sub-stuck/photo.jpg`,
      archiveStatus: 'failed',
      submittedAt: NOW - STUCK_SUBMISSION_AGE_MS,
    });
    const staleSyncing = makeDocSnap('sub-stale-syncing', {
      storagePath: `activity_wall_media/${SESSION_ID}/sub-stale-syncing/photo.jpg`,
      archiveStatus: 'syncing',
      archiveStartedAt: NOW - STUCK_SUBMISSION_AGE_MS,
    });
    const freshSyncing = makeDocSnap('sub-fresh-syncing', {
      storagePath: `activity_wall_media/${SESSION_ID}/sub-fresh-syncing/photo.jpg`,
      archiveStatus: 'syncing',
      archiveStartedAt: NOW - 1000,
    });
    const db = {
      collectionGroup: () => ({
        where: (field: string) => ({
          orderBy: () => ({
            limit: () => ({
              get: () =>
                Promise.resolve(
                  field === 'archiveStatus'
                    ? {
                        empty: false,
                        size: 3,
                        docs: [stuckFailed, staleSyncing, freshSyncing],
                      }
                    : { empty: true, size: 0, docs: [] }
                ),
            }),
          }),
          limit: () => ({
            get: () => Promise.resolve({ empty: true, size: 0, docs: [] }),
          }),
        }),
      }),
      collection: () => ({
        doc: () => ({
          get: () => Promise.resolve({ data: () => undefined }),
          set: () => Promise.resolve(),
        }),
      }),
    };
    const archiveOne = vi.fn(() => Promise.resolve());
    const summary = await runSweepActivityWallArchives(db as never, {
      archiveOne,
      listObjects: vi.fn(() => Promise.resolve([])),
      deleteObject: vi.fn(() => Promise.resolve()),
      now: () => NOW,
    });

    expect(archiveOne).toHaveBeenCalledTimes(2);
    expect(archiveOne).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      submissionId: 'sub-stuck',
    });
    expect(archiveOne).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      submissionId: 'sub-stale-syncing',
    });
    expect(archiveOne).not.toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      submissionId: 'sub-fresh-syncing',
    });
    expect(summary.retried).toBe(2);
    expect(summary.recovered).toBe(2);
  });

  function makeStragglerDb(seed: Record<string, Bag>) {
    const docs = new Map<string, Bag>(
      Object.entries(seed).map(([k, v]) => [k, { ...v }])
    );
    const cursor: Bag = {};
    const ref = (path: string) => {
      const parts = path.split('/');
      return {
        id: parts[parts.length - 1],
        path,
        parent: {
          parent: {
            id: parts[1],
            parent: { id: parts[0] },
          },
        },
        update: (patch: Bag) => {
          const current = docs.get(path);
          if (!current) return Promise.reject(new Error('not-found'));
          docs.set(path, mergeInto({ ...current }, patch));
          return Promise.resolve();
        },
      };
    };
    const snap = (path: string) => ({
      id: path.split('/').pop(),
      exists: docs.has(path),
      ref: ref(path),
      data: () => (docs.has(path) ? { ...docs.get(path) } : undefined),
    });
    const key = (path: string): [number, string] => [
      Number(docs.get(path)?.submittedAt ?? 0),
      path,
    ];
    const before = (a: [number, string], b: [number, string]) =>
      a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
    const query = (
      statuses: unknown[],
      limit: number,
      after: [number, string] | null
    ): Bag => ({
      where: (_f: string, _op: string, value: unknown[]) =>
        query(value, limit, after),
      orderBy: () => query(statuses, limit, after),
      limit: (n: number) => query(statuses, n, after),
      startAfter: (at: number | { ref: { path: string }; data: () => Bag }) =>
        query(
          statuses,
          limit,
          typeof at === 'number'
            ? [at, '\uffff']
            : [Number(at.data()?.submittedAt ?? 0), at.ref.path]
        ),
      get: () => {
        const page = [...docs.keys()]
          .filter((p) => statuses.includes(docs.get(p)?.archiveStatus))
          .map(key)
          .filter((k) => !after || before(after, k))
          .sort((a, b) => (before(a, b) ? -1 : before(b, a) ? 1 : 0))
          .slice(0, limit)
          .map(([, p]) => snap(p));
        return Promise.resolve({
          empty: page.length === 0,
          size: page.length,
          docs: page,
        });
      },
    });
    const db = {
      collectionGroup: () => query([], Infinity, null),
      doc: (path: string) => ({ get: () => Promise.resolve(snap(path)) }),
      collection: () => ({
        doc: () => ({
          get: () => Promise.resolve({ data: () => ({ ...cursor }) }),
          set: (data: Bag) => {
            for (const k of Object.keys(cursor)) delete cursor[k];
            Object.assign(cursor, data);
            return Promise.resolve();
          },
          create: () => Promise.resolve(),
          collection: () => ({ doc: (id: string) => ref(id) }),
        }),
        orderBy: () => ({
          endBefore: () => ({
            limit: () => ({
              get: () => Promise.resolve({ empty: true, size: 0, docs: [] }),
            }),
          }),
        }),
      }),
    };
    return { db, docs, cursor };
  }

  const subPath = (id: string) =>
    `${SESSIONS_COLLECTION}/${SESSION_ID}/submissions/${id}`;
  const ownMedia = (id: string) =>
    `activity_wall_media/${SESSION_ID}/${id}/photo.jpg`;

  it('settles text posts and foreign paths, and reaches a real straggler behind more than a run of junk', async () => {
    const seed: Record<string, Bag> = {};
    const TEXT = 3000;
    const CONSENT = MAX_STRAGGLERS_SCANNED_PER_RUN + 200;
    for (let i = 0; i < TEXT; i++) {
      const id = `t${String(i).padStart(5, '0')}`;
      seed[subPath(id)] = {
        type: 'text',
        archiveStatus: 'firebase',
        submittedAt: -1_000_000 + i,
      };
    }
    for (let i = 0; i < CONSENT; i++) {
      const id = `c${String(i).padStart(5, '0')}`;
      seed[subPath(id)] = {
        storagePath: ownMedia(id),
        archiveStatus: 'failed',
        archiveError: 'needs-consent',
        lastAttemptAt: NOW - 2 * STUCK_SUBMISSION_AGE_MS,
        submittedAt: i,
      };
    }
    seed[subPath('foreign')] = {
      storagePath: ownMedia('someone-else'),
      archiveStatus: 'firebase',
      submittedAt: CONSENT + 1,
    };
    seed[subPath('real')] = {
      storagePath: ownMedia('real'),
      archiveStatus: 'firebase',
      submittedAt: NOW - 2 * STUCK_SUBMISSION_AGE_MS,
    };
    const { db, docs } = makeStragglerDb(seed);
    const archived: string[] = [];
    const archiveOne = vi.fn((input: { submissionId: string }) => {
      archived.push(input.submissionId);
      return Promise.resolve();
    });
    const reached = () =>
      archiveOne.mock.calls.some(([input]) => input.submissionId === 'real');
    let runs = 0;
    while (runs < 6 && !reached()) {
      await runSweepActivityWallArchives(db as never, {
        archiveOne,
        listObjects: vi.fn(() => Promise.resolve([])),
        deleteObject: vi.fn(() => Promise.resolve()),
        now: () => NOW,
      });
      runs++;
    }
    expect(reached()).toBe(true);
    expect(runs).toBeLessThanOrEqual(2);
    expect(
      archiveOne.mock.calls.some(([input]) =>
        input.submissionId.startsWith('c')
      )
    ).toBe(false);
    expect(docs.get(subPath('t00000'))?.archiveStatus).toBeUndefined();
    expect(docs.get(subPath('foreign'))?.archiveStatus).toBe('lost');
    expect(docs.get(subPath('c00000'))?.archiveStatus).toBe('failed');
  });

  it('passes over a pending upload without retrying it', async () => {
    const { db } = makeStragglerDb({
      [subPath('held')]: {
        storagePath: ownMedia('held'),
        archiveStatus: 'firebase',
        status: 'pending',
        submittedAt: NOW - 2 * STUCK_SUBMISSION_AGE_MS,
      },
    });
    const archiveOne = vi.fn(() => Promise.resolve());
    const summary = await runSweepActivityWallArchives(db as never, {
      archiveOne,
      listObjects: vi.fn(() => Promise.resolve([])),
      deleteObject: vi.fn(() => Promise.resolve()),
      now: () => NOW,
    });
    expect(archiveOne).not.toHaveBeenCalled();
    expect(summary.retried).toBe(0);
  });

  it('retries a needs-consent failure only after a day', () => {
    const consent = {
      archiveStatus: 'failed',
      archiveError: 'needs-consent',
      lastAttemptAt: NOW - 2 * STUCK_SUBMISSION_AGE_MS,
    };
    expect(isStuckSubmission(consent, NOW)).toBe(false);
    expect(isStuckSubmission(consent, NOW + CONSENT_RETRY_BACKOFF_MS)).toBe(
      true
    );
  });

  it('records a phase error but still runs the remaining phases', async () => {
    const { state, db, deps } = makeCleanupDb(1, { stragglersError: true });
    const d = deps(() => NOW, { listObjects: () => Promise.resolve([]) });
    const summary = await runSweepActivityWallArchives(db as never, d);
    expect(summary.phaseErrors).toHaveLength(1);
    expect(summary.phaseErrors[0]).toContain('retryStragglers');
    expect(summary.cleanupRetried).toBe(1);
    expect(summary.cleanupCleared).toBe(1);
    expect(state.get('sub-0')?.pending).toBe(false);
  });
});

describe('listBucketObjects', () => {
  const makeBucket = (pages: string[][]) => ({
    getFiles: vi.fn((query: { pageToken?: string }) => {
      const index = query.pageToken ? Number(query.pageToken) : 0;
      const files = (pages[index] ?? []).map((name) => ({
        name,
        metadata: { timeCreated: '2024-01-01T00:00:00.000Z' },
      }));
      const next =
        index + 1 < pages.length ? { pageToken: `${index + 1}` } : null;
      return Promise.resolve([files, next] as [
        Array<{ name: string; metadata?: { timeCreated?: string } }>,
        { pageToken?: string } | null,
      ]);
    }),
  });

  it('follows page tokens until the prefix is exhausted', async () => {
    const bucket = makeBucket([['a/1'], ['a/2'], ['a/3']]);
    const objects = await listBucketObjects(bucket, 'a/');
    expect(objects.map((o) => o.name)).toEqual(['a/1', 'a/2', 'a/3']);
    expect(objects[0]?.createdAt).toBe(Date.parse('2024-01-01T00:00:00.000Z'));
    expect(bucket.getFiles).toHaveBeenCalledTimes(3);
  });

  it('stops at the runaway page guard', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const pages = Array.from({ length: MAX_STORAGE_PAGES + 5 }, (_, i) => [
      `a/${i}`,
    ]);
    const bucket = makeBucket(pages);
    const objects = await listBucketObjects(bucket, 'a/');
    expect(objects).toHaveLength(MAX_STORAGE_PAGES);
    expect(bucket.getFiles).toHaveBeenCalledTimes(MAX_STORAGE_PAGES);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('deleteDriveFile', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stubFetch = (status: number) => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({ ok: status >= 200 && status < 300, status })
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('sends a DELETE with the bearer token and resolves on 204', async () => {
    const fetchMock = stubFetch(204);
    await expect(deleteDriveFile('tok', 'a/b')).resolves.toBeUndefined();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      { method: string; headers: Record<string, string> },
    ];
    expect(url).toContain('/files/a%2Fb');
    expect(init.method).toBe('DELETE');
    expect(init.headers.Authorization).toBe('Bearer tok');
  });

  it('treats 404 as already deleted', async () => {
    stubFetch(404);
    await expect(deleteDriveFile('tok', 'f')).resolves.toBeUndefined();
  });

  it('throws on 500', async () => {
    stubFetch(500);
    await expect(deleteDriveFile('tok', 'f')).rejects.toThrow(/\(500\)/);
  });
});

describe('Activity Wall moderation and Drive sharing', () => {
  const DOMAIN_PERMISSION = {
    type: 'domain',
    domain: 'school.org',
    role: 'reader',
    allowFileDiscovery: false,
  };
  const archivedPost = (overrides: Bag = {}): SeedOptions =>
    baseSeed({
      submission: {
        archiveStatus: 'archived',
        storagePath: undefined,
        driveFileId: 'drive-1',
        status: 'approved',
        ...overrides,
      },
    });
  const input = { sessionId: SESSION_ID, submissionId: SUBMISSION_ID };

  it('leaves a pending post in Storage until it is approved', async () => {
    const { db, state } = makeStubDb(
      baseSeed({
        session: { driveVisibility: 'anyone' },
        submission: { status: 'pending' },
      })
    );
    const deps = makeDeps(db);
    await expect(call(deps)).resolves.toEqual({ archiveStatus: 'skipped' });
    expect(deps.uploadToDrive).not.toHaveBeenCalled();
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(deps.deleteObject).not.toHaveBeenCalled();
    expect(state?.archiveStatus).toBe('firebase');
    expect(state?.storagePath).toBe(GOOD_PATH);
  });

  it('archives a held upload once it is approved, and not before', () => {
    const pending = {
      storagePath: GOOD_PATH,
      archiveStatus: 'firebase',
      status: 'pending',
    };
    const approved = { ...pending, status: 'approved' };
    expect(shouldArchiveSubmission(pending)).toBe(false);
    expect(shouldArchiveSubmission(approved)).toBe(true);
    expect(shouldArchiveSubmission({ ...pending, status: undefined })).toBe(
      true
    );
  });

  it('decides the sharing change from status and the held marker', () => {
    expect(
      wallPostSharingAction({
        archiveStatus: 'archived',
        driveFileId: 'd',
        status: 'approved',
        drivePermission: HELD_FOR_REVIEW_PERMISSION,
      })
    ).toBe('share');
    expect(
      wallPostSharingAction({
        archiveStatus: 'archived',
        driveFileId: 'd',
        status: 'pending',
        drivePermission: 'anyone',
      })
    ).toBe('unshare');
    expect(
      wallPostSharingAction({
        archiveStatus: 'archived',
        driveFileId: 'd',
        status: 'pending',
      })
    ).toBe('unshare');
    expect(
      wallPostSharingAction({
        archiveStatus: 'archived',
        driveFileId: 'd',
        status: 'approved',
      })
    ).toBeNull();
    expect(
      wallPostSharingAction({ archiveStatus: 'syncing', status: 'pending' })
    ).toBeNull();
  });

  it('shares a held post once it is approved', async () => {
    const { db, state } = makeStubDb(
      archivedPost({ drivePermission: HELD_FOR_REVIEW_PERMISSION })
    );
    const deps = makeDeps(db);
    await expect(syncWallPostSharing(deps, input)).resolves.toBe('shared');
    expect(deps.setDrivePermission).toHaveBeenCalledWith(
      'token',
      'drive-1',
      DOMAIN_PERMISSION
    );
    expect(state?.drivePermission).toBe('domain');
  });

  it('unshares a post that goes back to pending', async () => {
    const { db, state } = makeStubDb(
      archivedPost({ status: 'pending', drivePermission: 'anyone' })
    );
    const deps = makeDeps(db);
    await expect(syncWallPostSharing(deps, input)).resolves.toBe('unshared');
    expect(deps.removeSharedPermissions).toHaveBeenCalledWith(
      'token',
      'drive-1'
    );
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(state?.drivePermission).toBe(HELD_FOR_REVIEW_PERMISSION);
  });

  it('never touches a Drive file the archive did not record', async () => {
    const { db, state } = makeStubDb(
      archivedPost({ drivePermission: HELD_FOR_REVIEW_PERMISSION })
    );
    const deps = makeDeps(db, {
      isRecordedDriveUpload: vi.fn(() => Promise.resolve(false)),
    });
    await expect(syncWallPostSharing(deps, input)).resolves.toBe('unchanged');
    expect(deps.getAccessToken).not.toHaveBeenCalled();
    expect(deps.setDrivePermission).not.toHaveBeenCalled();
    expect(state?.drivePermission).toBe(HELD_FOR_REVIEW_PERMISSION);
  });

  it('takes the share back when the post returns to pending while it was being shared', async () => {
    const seeded = makeStubDb(
      archivedPost({ drivePermission: HELD_FOR_REVIEW_PERMISSION })
    );
    const deps = makeDeps(seeded.db, {
      setDrivePermission: vi.fn(() => {
        if (seeded.state) seeded.state.status = 'pending';
        return Promise.resolve();
      }),
    });
    await expect(syncWallPostSharing(deps, input)).resolves.toBe('unshared');
    expect(deps.setDrivePermission).toHaveBeenCalledTimes(1);
    expect(deps.removeSharedPermissions).toHaveBeenCalledWith(
      'token',
      'drive-1'
    );
    expect(seeded.state?.drivePermission).toBe(HELD_FOR_REVIEW_PERMISSION);
  });

  it('takes the share back when the post is deleted while it was being shared', async () => {
    const seeded = makeStubDb(
      archivedPost({ drivePermission: HELD_FOR_REVIEW_PERMISSION })
    );
    const deps = makeDeps(seeded.db, {
      setDrivePermission: vi.fn(() => {
        seeded.deleteSubmission();
        return Promise.resolve();
      }),
    });
    await expect(syncWallPostSharing(deps, input)).resolves.toBe('unchanged');
    expect(deps.removeSharedPermissions).toHaveBeenCalledWith(
      'token',
      'drive-1'
    );
  });

  it('unshares the Drive copy of a deleted post', async () => {
    const deps = makeDeps({});
    await expect(
      unshareDeletedWallPost(deps, input, {
        driveFileId: 'drive-1',
        drivePermission: 'anyone',
      })
    ).resolves.toBe(true);
    expect(deps.isRecordedDriveUpload).toHaveBeenCalledWith(
      `${SESSIONS_COLLECTION}/${SESSION_ID}/submissions/${SUBMISSION_ID}`,
      'drive-1'
    );
    expect(deps.removeSharedPermissions).toHaveBeenCalledWith(
      'token',
      'drive-1'
    );
  });

  it('unshares a deleted post whatever its recorded sharing says', async () => {
    const deps = makeDeps({});
    for (const drivePermission of [HELD_FOR_REVIEW_PERMISSION, 'private']) {
      await expect(
        unshareDeletedWallPost(deps, input, {
          driveFileId: 'drive-1',
          drivePermission,
        })
      ).resolves.toBe(true);
    }
    expect(deps.removeSharedPermissions).toHaveBeenCalledTimes(2);
  });

  it('leaves unrecorded and unarchived deleted posts alone', async () => {
    const unrecorded = makeDeps(
      {},
      { isRecordedDriveUpload: vi.fn(() => Promise.resolve(false)) }
    );
    await expect(
      unshareDeletedWallPost(unrecorded, input, { driveFileId: 'x' })
    ).resolves.toBe(false);
    const deps = makeDeps({});
    await expect(
      unshareDeletedWallPost(deps, input, { storagePath: GOOD_PATH })
    ).resolves.toBe(false);
    expect(unrecorded.removeSharedPermissions).not.toHaveBeenCalled();
    expect(deps.removeSharedPermissions).not.toHaveBeenCalled();
  });
});

describe('removeSharedDrivePermissions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('deletes only the anyone and domain permissions', async () => {
    const fetchMock = vi.fn((_url: string, init?: { method?: string }) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? { ok: true, status: 204, json: () => Promise.resolve({}) }
          : {
              ok: true,
              status: 200,
              json: () =>
                Promise.resolve({
                  permissions: [
                    { id: 'owner-1', type: 'user' },
                    { id: 'anyoneWithLink', type: 'anyone' },
                    { id: 'dom-1', type: 'domain' },
                  ],
                }),
            }
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    await removeSharedDrivePermissions('tok', 'file-1');
    const deleted = fetchMock.mock.calls
      .filter(([, init]) => init?.method === 'DELETE')
      .map(([url]) => url);
    expect(deleted).toHaveLength(2);
    expect(deleted[0]).toContain('/files/file-1/permissions/anyoneWithLink');
    expect(deleted[1]).toContain('/files/file-1/permissions/dom-1');
  });

  it('treats a missing file as already unshared', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, status: 404 }))
    );
    await expect(
      removeSharedDrivePermissions('tok', 'gone')
    ).resolves.toBeUndefined();
  });
});

describe('buildDefaultWallArchiveDeps Drive folders', () => {
  afterEach(() => vi.unstubAllGlobals());

  type Folder = { id: string; name: string; parent?: string };

  const stubDrive = (folders: Folder[], racers: number) => {
    const fileParents: string[] = [];
    const deletes: string[] = [];
    let waiting = racers;
    let release: () => void = () => undefined;
    const allLooked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reply = (body: unknown) => new Response(JSON.stringify(body));
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      const method = init?.method ?? 'GET';
      if (method === 'GET') {
        const q = url.searchParams.get('q') ?? '';
        const name = /^name = '(.*?)' and/.exec(q)?.[1];
        const parent = /'([^']+)' in parents/.exec(q)?.[1];
        const found = folders.filter(
          (f) => (!name || f.name === name) && (!parent || f.parent === parent)
        );
        if (name === 'SpartBoard' && waiting > 0) {
          if (--waiting === 0) release();
          await allLooked;
        }
        return reply({ files: found });
      }
      if (method === 'DELETE') {
        deletes.push(url.pathname);
        return reply({});
      }
      if (method === 'PATCH') return reply({});
      const body = JSON.parse(init?.body as string) as {
        name: string;
        parents?: string[];
        mimeType?: string;
      };
      if (!body.mimeType) {
        fileParents.push(body.parents?.[0] ?? '');
        return reply({ id: `file-${fileParents.length}` });
      }
      const id = `folder-${folders.length + 1}-${body.name}`;
      folders.push({ id, name: body.name, parent: body.parents?.[0] });
      return reply({ id });
    });
    return { fileParents, deletes };
  };

  const upload = (file: string) =>
    buildDefaultWallArchiveDeps().uploadToDrive(
      'token',
      Buffer.from('x'),
      'image/jpeg',
      file,
      'Activity Walls/Trip'
    );

  it('gives concurrent uploads the same folders and deletes nothing', async () => {
    const drive = stubDrive([], 2);
    await Promise.all([upload('a.jpg'), upload('b.jpg')]);

    expect(drive.fileParents[0]).toBe(drive.fileParents[1]);
    expect(drive.deletes).toEqual([]);
  });

  it('uses the oldest folder and keeps a newer duplicate that has a file', async () => {
    const folders: Folder[] = [
      { id: 'old', name: 'SpartBoard' },
      { id: 'new', name: 'SpartBoard' },
      { id: 'kept', name: 'photo.jpg', parent: 'new' },
    ];
    const drive = stubDrive(folders, 0);
    await upload('a.jpg');

    expect(folders.find((f) => f.name === 'Activity Walls')?.parent).toBe(
      'old'
    );
    expect(folders.map((f) => f.id)).toEqual(
      expect.arrayContaining(['old', 'new', 'kept'])
    );
    expect(drive.deletes).toEqual([]);
  });
});
