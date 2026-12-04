// Unit tests for the student playback proxy (Brief 3.6). Firestore is a tiny
// in-memory fake; Drive and the feature gate are injected stubs, so only the
// authorization decisions the brief specifies are under test.

import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  auth: vi.fn(() => ({ getUser: vi.fn() })),
  storage: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { delete: () => ({ __delete: true }) },
  }),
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

vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `secret:${name}` }),
}));

vi.mock('ffmpeg-static', () => ({ default: '/usr/bin/ffmpeg' }));
vi.mock('fluent-ffmpeg', () => ({
  default: Object.assign(vi.fn(), { setFfmpegPath: vi.fn() }),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./googleOAuth', () => ({
  refreshGoogleAccessTokenForUid: vi.fn(),
}));
vi.mock('./studentAssignmentTargets', () => ({
  loadTargetDirectory: vi.fn(),
  uidForRef: () => 'uid',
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
  getQuizArtifactPlaybackUrl,
  gradingKeyFor,
  MAX_PLAYBACK_BYTES,
  MAX_PLAYBACK_BYTES_BY_PART,
  parsePlaybackRequest,
  playbackBlockReason,
  playbackMimeType,
  resolveArtifactPlayback,
  selectPlaybackTake,
  type PlaybackDeps,
} from './getQuizArtifactPlaybackUrl';
import {
  QUIZ_MEDIA_ARCHIVE_SECRETS,
  QUIZ_MEDIA_GOOGLE_SECRETS,
} from './quizMediaArchive';

const STUDENT = 'student-1';
const TEACHER = 'teacher-1';

type Doc = Record<string, unknown>;

function makeDb(docs: Record<string, Doc>) {
  const get = (path: string) => ({
    get: () =>
      Promise.resolve({
        exists: docs[path] !== undefined,
        data: () => docs[path],
      }),
  });
  return {
    collection: (c: string) => ({
      doc: (id: string) => ({
        ...get(`${c}/${id}`),
        collection: (sub: string) => ({
          doc: (subId: string) => get(`${c}/${id}/${sub}/${subId}`),
        }),
      }),
    }),
  } as unknown as PlaybackDeps['db'];
}

function makeAnswers(takes: number[] = [1, 2]) {
  return takes.map((takeIndex) => ({
    questionId: 'q1',
    takeIndex,
    artifacts: [
      {
        id: `a${takeIndex}`,
        slot: 'primary',
        kind: 'audio',
        mimeType: 'audio/webm',
        durationMs: 4000,
      },
    ],
  }));
}

function makeDocs(
  overrides: {
    session?: Doc;
    response?: Doc;
  } = {}
): Record<string, Doc> {
  return {
    'quiz_sessions/s1': {
      teacherUid: TEACHER,
      scoreVisibility: 'score-and-responses',
      mediaResponseEnabled: true,
      ...overrides.session,
    },
    'quiz_sessions/s1/responses/r1': {
      studentUid: STUDENT,
      answers: makeAnswers(),
      artifactArchive: {
        a1: { archiveStatus: 'archived', driveFileId: 'drive-a1' },
        a2: { archiveStatus: 'archived', driveFileId: 'drive-a2' },
      },
      ...overrides.response,
    },
  };
}

function makeDeps(
  docs: Record<string, Doc>,
  over: Partial<PlaybackDeps> = {}
): PlaybackDeps {
  return {
    db: makeDb(docs),
    getAccessToken: () => Promise.resolve('token'),
    downloadDriveFile: () => Promise.resolve(Buffer.from('audio-bytes')),
    isFeatureGranted: () => Promise.resolve(true),
    isWhiteboardGranted: () => Promise.resolve(true),
    ...over,
  };
}

const REQ = {
  sessionId: 's1',
  responseKey: 'r1',
  questionId: 'q1',
  slot: 'primary' as const,
  callerUid: STUDENT,
};

describe('playback secrets', () => {
  it('takes only the Google OAuth trio, not the archive bundle', () => {
    expect(QUIZ_MEDIA_GOOGLE_SECRETS).toHaveLength(3);
    expect(QUIZ_MEDIA_ARCHIVE_SECRETS.length).toBeGreaterThan(
      QUIZ_MEDIA_GOOGLE_SECRETS.length
    );
    for (const s of QUIZ_MEDIA_GOOGLE_SECRETS) {
      expect(QUIZ_MEDIA_ARCHIVE_SECRETS).toContain(s);
    }
  });
});

describe('parsePlaybackRequest', () => {
  it('fails closed on missing identifiers', () => {
    expect(() => parsePlaybackRequest({ sessionId: 's1' })).toThrow();
    expect(() => parsePlaybackRequest({})).toThrow();
  });

  it('rejects an unknown slot and a path-traversing key', () => {
    expect(() => parsePlaybackRequest({ ...REQ, slot: 'sneaky' })).toThrow();
    expect(() =>
      parsePlaybackRequest({ ...REQ, responseKey: '../other' })
    ).toThrow();
  });

  it('defaults the part to audio and rejects an unknown part', () => {
    expect(
      parsePlaybackRequest({
        sessionId: 's1',
        responseKey: 'r1',
        questionId: 'q1',
      }).part
    ).toBe('audio');
    expect(parsePlaybackRequest({ ...REQ, part: 'log' }).part).toBe('log');
    expect(() => parsePlaybackRequest({ ...REQ, part: 'video' })).toThrow();
  });

  it('defaults the slot to primary', () => {
    expect(
      parsePlaybackRequest({
        sessionId: 's1',
        responseKey: 'r1',
        questionId: 'q1',
      }).slot
    ).toBe('primary');
  });
});

describe('gradingKeyFor', () => {
  it('leaves the primary slot unsuffixed for back-compat', () => {
    expect(gradingKeyFor('q1', 'primary')).toBe('q1');
    expect(gradingKeyFor('q1', 'addendum')).toBe('q1::addendum');
  });
});

describe('playbackBlockReason', () => {
  it('treats every non-archived status as not playable', () => {
    expect(playbackBlockReason(undefined)).toBe('archiving');
    expect(playbackBlockReason({ archiveStatus: 'syncing' })).toBe('archiving');
    expect(playbackBlockReason({ archiveStatus: 'failed' })).toBe('failed');
    expect(playbackBlockReason({ archiveStatus: 'lost' })).toBe('failed');
    expect(playbackBlockReason({ archiveStatus: 'deleting' })).toBe('deleted');
    expect(playbackBlockReason({ archiveStatus: 'deleted' })).toBe('deleted');
    expect(playbackBlockReason({ archiveStatus: 'delete-failed' })).toBe(
      'deleted'
    );
    expect(playbackBlockReason({ archiveStatus: 'archived' })).toBe(
      'archiving'
    );
    expect(
      playbackBlockReason({ archiveStatus: 'archived', driveFileId: 'x' })
    ).toBeNull();
  });
});

describe('selectPlaybackTake', () => {
  it('resolves the highest takeIndex when no grade pins one', () => {
    expect(
      selectPlaybackTake(makeAnswers([1, 2, 3]), 'q1', 'primary')
    ).toMatchObject({ takeIndex: 3 });
  });

  it('resolves the graded take when the teacher pinned one', () => {
    expect(
      selectPlaybackTake(makeAnswers([1, 2, 3]), 'q1', 'primary', 1)
    ).toMatchObject({ takeIndex: 1 });
  });

  it('falls back to the highest take when the pin does not exist', () => {
    expect(
      selectPlaybackTake(makeAnswers([1, 2]), 'q1', 'primary', 9)
    ).toMatchObject({ takeIndex: 2 });
  });

  it('ignores other questions, other slots and non-audio artifacts', () => {
    const answers = [
      {
        questionId: 'other',
        takeIndex: 9,
        artifacts: [{ id: 'x', kind: 'audio', slot: 'primary' }],
      },
      {
        questionId: 'q1',
        takeIndex: 5,
        artifacts: [{ id: 'y', kind: 'audio', slot: 'addendum' }],
      },
      {
        questionId: 'q1',
        takeIndex: 4,
        artifacts: [{ id: 'z', kind: 'text', slot: 'primary' }],
      },
      ...makeAnswers([1]),
    ];
    expect(selectPlaybackTake(answers, 'q1', 'primary')).toMatchObject({
      takeIndex: 1,
    });
  });

  it('returns null when the question has no audio take', () => {
    expect(selectPlaybackTake([], 'q1', 'primary')).toBeNull();
  });
});

// INT-B8: one composite grading key. Drift between this and the client's
// `gradingKey` (utils/mediaGrading.ts) would grade the addendum under the
// primary's key and silently overwrite it. `functions/` has no path alias to
// the client tree, so the contract is pinned as a shared table here and
// asserted against `gradingKey` in utils/mediaGrading.test.ts.
export const GRADING_KEY_CONTRACT: [string, string, string][] = [
  ['q1', 'primary', 'q1'],
  ['q1', 'addendum', 'q1::addendum'],
];

describe('gradingKeyFor matches the client helper for every ArtifactSlot', () => {
  it.each(GRADING_KEY_CONTRACT)('%s / %s', (questionId, slot, expected) => {
    expect(gradingKeyFor(questionId, slot)).toBe(expected);
  });
});

describe('resolveArtifactPlayback', () => {
  it('denies before the teacher publishes', async () => {
    const docs = makeDocs({ session: { scoreVisibility: undefined } });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies when results were unpublished back to none', async () => {
    const docs = makeDocs({ session: { scoreVisibility: 'none' } });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies a score-on-submit student before the teacher publishes', async () => {
    const docs = makeDocs({
      session: { scoreVisibility: 'none', showScoreOnSubmit: true },
      response: { status: 'completed', score: 80 },
    });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('serves a student whose results were shown to them alone', async () => {
    const docs = makeDocs({
      session: { scoreVisibility: undefined },
      response: {
        resultsOverride: { mode: 'shown', visibility: 'score-and-responses' },
      },
    });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).resolves.toMatchObject({ status: 'ready' });
  });

  it('denies once a per-student publish has expired', async () => {
    const docs = makeDocs({
      session: { scoreVisibility: undefined },
      response: {
        resultsOverride: {
          mode: 'shown',
          visibility: 'score-and-responses',
          expiresAt: Date.now() - 1000,
        },
      },
    });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies a student hidden from a class-wide publish', async () => {
    const docs = makeDocs({
      response: { resultsOverride: { mode: 'hidden' } },
    });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies when the session predates the media marker', async () => {
    const docs = makeDocs({ session: { mediaResponseEnabled: undefined } });
    await expect(
      resolveArtifactPlayback(REQ, makeDeps(docs))
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('denies when the fail-closed feature record does not grant access', async () => {
    const deps = makeDeps(makeDocs(), {
      isFeatureGranted: () => Promise.resolve(false),
    });
    await expect(resolveArtifactPlayback(REQ, deps)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('denies a forged responseKey belonging to a classmate', async () => {
    const deps = makeDeps(makeDocs());
    await expect(
      resolveArtifactPlayback({ ...REQ, callerUid: 'other-student' }, deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('reports a mid-archive take as not available rather than erroring', async () => {
    const docs = makeDocs({
      response: {
        studentUid: STUDENT,
        answers: makeAnswers([1]),
        artifactArchive: { a1: { archiveStatus: 'syncing' } },
      },
    });
    const download = vi.fn();
    const result = await resolveArtifactPlayback(
      REQ,
      makeDeps(docs, { downloadDriveFile: download })
    );
    expect(result).toEqual({ status: 'not-available', reason: 'archiving' });
    expect(download).not.toHaveBeenCalled();
  });

  it('reports a compliance-deleted take as not available', async () => {
    const docs = makeDocs({
      response: {
        studentUid: STUDENT,
        answers: makeAnswers([1]),
        artifactArchive: { a1: { archiveStatus: 'deleted' } },
      },
    });
    await expect(resolveArtifactPlayback(REQ, makeDeps(docs))).resolves.toEqual(
      { status: 'not-available', reason: 'deleted' }
    );
  });

  it('never serves a Drive copy archived from another object', async () => {
    const own = 'quiz_response_media/s1/r1/a1.webm';
    const docs = makeDocs({
      response: {
        studentUid: STUDENT,
        answers: makeAnswers([1]).map((answer) => ({
          ...answer,
          artifacts: answer.artifacts.map((a) => ({ ...a, storagePath: own })),
        })),
        artifactArchive: {
          a1: {
            archiveStatus: 'archived',
            driveFileId: 'drive-victim',
            sourcePath: 'paper_written_crops/teacher/scan-1/4/q1.webp',
          },
        },
      },
    });
    const download = vi.fn();
    await expect(
      resolveArtifactPlayback(
        REQ,
        makeDeps(docs, { downloadDriveFile: download })
      )
    ).resolves.toEqual({ status: 'not-available', reason: 'no-recording' });
    expect(download).not.toHaveBeenCalled();
  });

  it('returns the bytes for the owning student once published and archived', async () => {
    const result = await resolveArtifactPlayback(REQ, makeDeps(makeDocs()));
    expect(result).toMatchObject({
      status: 'ready',
      artifactId: 'a2',
      takeIndex: 2,
      mimeType: 'audio/mp4',
      data: Buffer.from('audio-bytes').toString('base64'),
      durationMs: 4000,
    });
  });

  it('serves a teacher-uploaded file as its own type', async () => {
    const docs = makeDocs({
      response: {
        studentUid: STUDENT,
        answers: [
          {
            questionId: 'q1',
            takeIndex: 0,
            artifacts: [
              {
                id: 't1',
                slot: 'primary',
                kind: 'audio',
                mimeType: 'audio/mpeg',
                durationMs: 9000,
                teacherUpload: true,
              },
            ],
          },
        ],
        artifactArchive: {
          t1: { archiveStatus: 'archived', driveFileId: 'drive-t1' },
        },
      },
    });
    const download = vi.fn(() => Promise.resolve(Buffer.from('mp3')));
    const result = await resolveArtifactPlayback(
      REQ,
      makeDeps(docs, { downloadDriveFile: download })
    );
    expect(result).toMatchObject({
      status: 'ready',
      artifactId: 't1',
      mimeType: 'audio/mpeg',
      durationMs: 9000,
    });
    expect(download).toHaveBeenCalledWith('token', 'drive-t1');
  });

  it('serves the graded take, not the newest one', async () => {
    const docs = makeDocs({
      response: {
        studentUid: STUDENT,
        answers: makeAnswers([1, 2]),
        grading: { q1: { gradedTakeIndex: 1 } },
        artifactArchive: {
          a1: { archiveStatus: 'archived', driveFileId: 'drive-a1' },
          a2: { archiveStatus: 'archived', driveFileId: 'drive-a2' },
        },
      },
    });
    const download = vi.fn(() => Promise.resolve(Buffer.from('one')));
    const result = await resolveArtifactPlayback(
      REQ,
      makeDeps(docs, { downloadDriveFile: download })
    );
    expect(result).toMatchObject({ status: 'ready', artifactId: 'a1' });
    expect(download).toHaveBeenCalledWith('token', 'drive-a1');
  });

  it('never hands the client a Drive id or a token', async () => {
    const result = await resolveArtifactPlayback(REQ, makeDeps(makeDocs()));
    expect(JSON.stringify(result)).not.toContain('drive-a2');
    expect(JSON.stringify(result)).not.toContain('token');
  });

  it('refuses an oversized file rather than truncating it', async () => {
    const deps = makeDeps(makeDocs(), {
      downloadDriveFile: () =>
        Promise.resolve(Buffer.alloc(MAX_PLAYBACK_BYTES + 1, 0x41)),
    });
    await expect(resolveArtifactPlayback(REQ, deps)).resolves.toEqual({
      status: 'not-available',
      reason: 'too-large',
    });
  });

  it('surfaces a Drive failure as unavailable, never as a leak', async () => {
    const deps = makeDeps(makeDocs(), {
      downloadDriveFile: () => Promise.reject(new Error('drive 500')),
    });
    await expect(resolveArtifactPlayback(REQ, deps)).rejects.toMatchObject({
      code: 'unavailable',
    });
  });

  it('reports no-recording for a question with no audio take', async () => {
    const docs = makeDocs({
      response: { studentUid: STUDENT, answers: [], artifactArchive: {} },
    });
    await expect(resolveArtifactPlayback(REQ, makeDeps(docs))).resolves.toEqual(
      { status: 'not-available', reason: 'no-recording' }
    );
  });

  it('fails closed on a missing session or response', async () => {
    await expect(
      resolveArtifactPlayback(REQ, makeDeps({}))
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(
      resolveArtifactPlayback(
        REQ,
        makeDeps({ 'quiz_sessions/s1': makeDocs()['quiz_sessions/s1'] })
      )
    ).rejects.toMatchObject({ code: 'not-found' });
  });
});

function whiteboardTake(takeIndex: number, withAudio = true) {
  return {
    questionId: 'q1',
    takeIndex,
    artifacts: [
      ...(withAudio
        ? [
            {
              id: `w${takeIndex}-audio`,
              slot: 'primary',
              kind: 'audio',
              durationMs: 9000,
            },
          ]
        : []),
      {
        id: `w${takeIndex}-picture`,
        slot: 'primary',
        kind: 'whiteboard',
        part: 'picture',
      },
      {
        id: `w${takeIndex}-log`,
        slot: 'primary',
        kind: 'whiteboard',
        part: 'log',
      },
    ],
  };
}

function whiteboardDocs(answers: Doc[], extra: Doc = {}) {
  const archive: Record<string, Doc> = {};
  for (const answer of answers) {
    for (const a of answer.artifacts as Array<{ id: string }>) {
      archive[a.id] = {
        archiveStatus: 'archived',
        driveFileId: `drive-${a.id}`,
      };
    }
  }
  return makeDocs({
    response: {
      studentUid: STUDENT,
      answers,
      artifactArchive: archive,
      ...extra,
    },
  });
}

describe('whiteboard playback', () => {
  it('serves the picture and the log of the newest take with their own types', async () => {
    const docs = whiteboardDocs([whiteboardTake(1), whiteboardTake(2)]);
    const download = vi.fn(() => Promise.resolve(Buffer.from('bytes')));
    const deps = makeDeps(docs, { downloadDriveFile: download });
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'picture' }, deps)
    ).resolves.toMatchObject({
      status: 'ready',
      artifactId: 'w2-picture',
      takeIndex: 2,
      mimeType: 'image/png',
    });
    const log = await resolveArtifactPlayback({ ...REQ, part: 'log' }, deps);
    expect(log).toMatchObject({
      status: 'ready',
      artifactId: 'w2-log',
      mimeType: 'application/json',
    });
    expect(log).not.toHaveProperty('durationMs');
    expect(download).toHaveBeenCalledWith('token', 'drive-w2-picture');
    expect(download).toHaveBeenCalledWith('token', 'drive-w2-log');
  });

  it('keeps every part on the pinned take', async () => {
    const docs = whiteboardDocs([whiteboardTake(1), whiteboardTake(2)], {
      grading: { q1: { gradedTakeIndex: 1 } },
    });
    const deps = makeDeps(docs);
    for (const part of ['audio', 'picture', 'log'] as const) {
      await expect(
        resolveArtifactPlayback({ ...REQ, part }, deps)
      ).resolves.toMatchObject({ artifactId: `w1-${part}`, takeIndex: 1 });
    }
  });

  it('reports no-recording for the audio of a draw-only take instead of an older take', async () => {
    const docs = whiteboardDocs([whiteboardTake(1), whiteboardTake(2, false)]);
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'audio' }, makeDeps(docs))
    ).resolves.toEqual({ status: 'not-available', reason: 'no-recording' });
  });

  it('denies every part of a whiteboard take when the whiteboard flag is off', async () => {
    const docs = whiteboardDocs([whiteboardTake(1)]);
    const download = vi.fn();
    const deps = makeDeps(docs, {
      isWhiteboardGranted: () => Promise.resolve(false),
      downloadDriveFile: download,
    });
    for (const part of ['audio', 'picture', 'log'] as const) {
      await expect(
        resolveArtifactPlayback({ ...REQ, part }, deps)
      ).rejects.toMatchObject({ code: 'permission-denied' });
    }
    expect(download).not.toHaveBeenCalled();
  });

  it('still denies a picture request with the whiteboard flag off when no take exists', async () => {
    const docs = makeDocs({
      response: { studentUid: STUDENT, answers: [], artifactArchive: {} },
    });
    const deps = makeDeps(docs, {
      isWhiteboardGranted: () => Promise.resolve(false),
    });
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'picture' }, deps)
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('leaves spoken takes alone when the whiteboard flag is off', async () => {
    const deps = makeDeps(makeDocs(), {
      isWhiteboardGranted: () => Promise.resolve(false),
    });
    await expect(resolveArtifactPlayback(REQ, deps)).resolves.toMatchObject({
      status: 'ready',
      artifactId: 'a2',
    });
  });

  it('a picture request on a spoken take finds no picture', async () => {
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'picture' }, makeDeps(makeDocs()))
    ).resolves.toEqual({ status: 'not-available', reason: 'no-recording' });
  });

  it('applies the per-part size ceiling', async () => {
    const docs = whiteboardDocs([whiteboardTake(1)]);
    const ok = makeDeps(docs, {
      downloadDriveFile: () =>
        Promise.resolve(Buffer.alloc(MAX_PLAYBACK_BYTES + 1, 0x41)),
    });
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'picture' }, ok)
    ).resolves.toMatchObject({ status: 'ready' });
    const big = makeDeps(docs, {
      downloadDriveFile: () =>
        Promise.resolve(Buffer.alloc(MAX_PLAYBACK_BYTES_BY_PART.log + 1, 0x41)),
    });
    await expect(
      resolveArtifactPlayback({ ...REQ, part: 'log' }, big)
    ).resolves.toEqual({ status: 'not-available', reason: 'too-large' });
  });

  it('still denies a classmate', async () => {
    const docs = whiteboardDocs([whiteboardTake(1)]);
    await expect(
      resolveArtifactPlayback(
        { ...REQ, part: 'picture', callerUid: 'other-student' },
        makeDeps(docs)
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('getQuizArtifactPlaybackUrl: a PIN token is limited to its own session', () => {
  const call = (token: Record<string, unknown>, sessionId: string) =>
    (getQuizArtifactPlaybackUrl as unknown as (r: unknown) => Promise<unknown>)(
      {
        auth: { uid: STUDENT, token },
        data: { sessionId, responseKey: 'r1', questionId: 'q1' },
      }
    );

  it('SECURITY: refuses a PIN token naming another session', async () => {
    await expect(
      call({ pinLogin: true, pinSessionId: 'session-a' }, 'session-b')
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('SECURITY: refuses a PIN token with no session once past the legacy grace', async () => {
    await expect(
      call({ pinLogin: true, auth_time: 1 }, 'session-b')
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('lets the PIN token past the guard for its own session', async () => {
    // Passing the guard reaches the session read, which the fake admin cannot serve.
    await expect(
      call({ pinLogin: true, pinSessionId: 'session-a' }, 'session-a')
    ).rejects.not.toMatchObject({ code: 'permission-denied' });
  });
});

describe('resolveArtifactPlayback: a PIN token cannot replay another session', () => {
  // s1 is the student's published class-B session; the PIN token was proven for session-a in class-a.
  const docs = () => makeDocs({ session: { classIds: ['class-b'] } });
  const pinA = { studentRole: true, pinLogin: true, classIds: ['class-a'] };
  const nowSec = () => Math.floor(Date.now() / 1000);

  it('SECURITY: denies a PIN token for session A on the same student’s session B', async () => {
    await expect(
      resolveArtifactPlayback(
        { ...REQ, callerClaims: { ...pinA, pinSessionId: 'session-a' } },
        makeDeps(docs())
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('SECURITY: denies a pre-scope PIN token whose class the session does not target', async () => {
    await expect(
      resolveArtifactPlayback(
        { ...REQ, callerClaims: { ...pinA, auth_time: nowSec() } },
        makeDeps(docs())
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('SECURITY: denies a pre-scope PIN token past the grace', async () => {
    await expect(
      resolveArtifactPlayback(
        {
          ...REQ,
          callerClaims: { ...pinA, classIds: ['class-b'], auth_time: 1 },
        },
        makeDeps(docs())
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('SECURITY: denies a student token whose classes the session does not target', async () => {
    const sso = { studentRole: true, sso: true, classIds: ['class-a'] };
    await expect(
      resolveArtifactPlayback({ ...REQ, callerClaims: sso }, makeDeps(docs()))
    ).rejects.toMatchObject({
      code: 'permission-denied',
      message: 'This activity is for a different class.',
    });
  });

  it('tells only a PIN student to join with a PIN (AB-384)', async () => {
    await expect(
      resolveArtifactPlayback(
        { ...REQ, callerClaims: { ...pinA, pinSessionId: 'session-a' } },
        makeDeps(docs())
      )
    ).rejects.toMatchObject({ message: 'Join this activity with your PIN.' });
  });

  it('still plays for an untargeted session and a non-student token', async () => {
    const sso = { studentRole: true, classIds: ['class-a'] };
    const open = makeDocs({ session: { classIds: [] } });
    await expect(
      resolveArtifactPlayback({ ...REQ, callerClaims: sso }, makeDeps(open))
    ).resolves.toMatchObject({ status: 'ready' });
    await expect(
      resolveArtifactPlayback({ ...REQ, callerClaims: {} }, makeDeps(docs()))
    ).resolves.toMatchObject({ status: 'ready' });
  });

  it('still plays for the SSO token and for the PIN token’s own session', async () => {
    const sso = { studentRole: true, sso: true, classIds: ['class-b'] };
    await expect(
      resolveArtifactPlayback({ ...REQ, callerClaims: sso }, makeDeps(docs()))
    ).resolves.toMatchObject({ status: 'ready' });
    await expect(
      resolveArtifactPlayback(
        { ...REQ, callerClaims: { ...pinA, pinSessionId: 's1' } },
        makeDeps(docs())
      )
    ).resolves.toMatchObject({ status: 'ready' });
    await expect(
      resolveArtifactPlayback(
        {
          ...REQ,
          callerClaims: { ...pinA, classIds: ['class-b'], auth_time: nowSec() },
        },
        makeDeps(docs())
      )
    ).resolves.toMatchObject({ status: 'ready' });
  });
});

describe('playbackMimeType', () => {
  it('keeps the archived type for student takes and unknown types', () => {
    expect(playbackMimeType('audio', { mimeType: 'audio/webm' })).toBe(
      'audio/mp4'
    );
    expect(
      playbackMimeType('audio', {
        teacherUpload: true,
        mimeType: 'text/html',
      })
    ).toBe('audio/mp4');
    expect(
      playbackMimeType('picture', {
        teacherUpload: true,
        mimeType: 'audio/mpeg',
      })
    ).toBe('image/png');
    expect(
      playbackMimeType('audio', { teacherUpload: true, mimeType: 'audio/wav' })
    ).toBe('audio/wav');
  });
});
