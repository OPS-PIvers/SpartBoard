// Unit tests for the student-side quiz media upload/archive queue (Brief 3.3).

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('firebase/storage', () => ({
  ref: vi.fn(),
  uploadBytesResumable: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('@/config/firebase', () => ({ storage: {}, functions: {} }));

import {
  buildQuizMediaStoragePath,
  quizMediaExtensionForMimeType,
  enqueueQuizMediaUpload,
  createTurnInUploadGate,
  resendRecording,
  waitForUploads,
  type QuizMediaUploadResult,
  __resetQuizMediaUploadQueue,
  MAX_QUIZ_MEDIA_BYTES,
  MAX_WHITEBOARD_PICTURE_BYTES,
  MAX_WHITEBOARD_LOG_BYTES,
  maxQuizMediaBytesFor,
  type QuizMediaUploadDeps,
  type QuizMediaUploadJob,
} from './quizMediaUpload';

function job(overrides: Partial<QuizMediaUploadJob> = {}): QuizMediaUploadJob {
  return {
    sessionId: 'sess-1',
    studentUid: 'student-1',
    responseKey: 'resp-1',
    questionId: 'q1',
    artifactId: 'art-1',
    blob: new Blob(['x']),
    mimeType: 'audio/webm;codecs=opus',
    ...overrides,
  };
}

function makeDeps(
  overrides: Partial<QuizMediaUploadDeps> = {}
): QuizMediaUploadDeps {
  return {
    uploadBlob: vi.fn(() => Promise.resolve()),
    archiveArtifact: vi.fn(() => Promise.resolve({ driveFileId: 'drive-1' })),
    ...overrides,
  };
}

beforeEach(() => {
  __resetQuizMediaUploadQueue();
  vi.clearAllMocks();
});

describe('storage path', () => {
  it('derives the extension from the recorder-chosen mime type', () => {
    expect(quizMediaExtensionForMimeType('audio/webm;codecs=opus')).toBe(
      'webm'
    );
    expect(quizMediaExtensionForMimeType('audio/mp4')).toBe('m4a');
    expect(quizMediaExtensionForMimeType('audio/ogg')).toBe('ogg');
    expect(quizMediaExtensionForMimeType('')).toBe('audio');
  });

  it('keys the transit path by response key so the storage rule can gate it', () => {
    expect(buildQuizMediaStoragePath('s1', 'resp-1', 'a1', 'audio/webm')).toBe(
      'quiz_response_media/s1/resp-1/a1.webm'
    );
    expect(
      buildQuizMediaStoragePath('s1', 'pin-3-481920', 'a1', 'audio/mp4')
    ).toBe('quiz_response_media/s1/pin-3-481920/a1.m4a');
  });

  it('names whiteboard pictures .png and drawing logs .json', () => {
    expect(buildQuizMediaStoragePath('s1', 'resp-1', 'p1', 'image/png')).toBe(
      'quiz_response_media/s1/resp-1/p1.png'
    );
    expect(
      buildQuizMediaStoragePath('s1', 'resp-1', 'l1', 'application/json')
    ).toBe('quiz_response_media/s1/resp-1/l1.json');
  });

  it('caps each type at its storage rule limit', () => {
    expect(maxQuizMediaBytesFor('audio/webm;codecs=opus')).toBe(
      MAX_QUIZ_MEDIA_BYTES
    );
    expect(maxQuizMediaBytesFor('image/png')).toBe(
      MAX_WHITEBOARD_PICTURE_BYTES
    );
    expect(maxQuizMediaBytesFor('application/json')).toBe(
      MAX_WHITEBOARD_LOG_BYTES
    );
  });
});

describe('enqueueQuizMediaUpload', () => {
  it('uploads then archives and reports uploaded', async () => {
    const deps = makeDeps();
    const result = await enqueueQuizMediaUpload(job(), deps);
    expect(result).toMatchObject({
      uploadState: 'uploaded',
      driveFileId: 'drive-1',
      storagePath: 'quiz_response_media/sess-1/resp-1/art-1.webm',
    });
  });

  it('rejects an oversized blob before touching Storage', async () => {
    const deps = makeDeps();
    const big = { size: MAX_QUIZ_MEDIA_BYTES + 1 } as Blob;
    const result = await enqueueQuizMediaUpload(job({ blob: big }), deps);
    expect(result.uploadState).toBe('failed');
    expect(deps.uploadBlob).not.toHaveBeenCalled();
  });

  it('uploads a picture over the audio cap but refuses one over its own', async () => {
    const deps = makeDeps();
    const pic = { size: MAX_QUIZ_MEDIA_BYTES + 1 } as Blob;
    const ok = await enqueueQuizMediaUpload(
      job({ artifactId: 'p1', blob: pic, mimeType: 'image/png' }),
      deps
    );
    expect(ok.uploadState).toBe('uploaded');
    const big = { size: MAX_WHITEBOARD_PICTURE_BYTES + 1 } as Blob;
    const refused = await enqueueQuizMediaUpload(
      job({ artifactId: 'p2', blob: big, mimeType: 'image/png' }),
      deps
    );
    expect(refused.uploadState).toBe('failed');
    expect(deps.uploadBlob).toHaveBeenCalledTimes(1);
  });

  it('retries the archive exactly once before failing', async () => {
    const archiveArtifact = vi.fn(() =>
      Promise.reject(new Error('drive down'))
    );
    const result = await enqueueQuizMediaUpload(
      job(),
      makeDeps({ archiveArtifact })
    );
    expect(archiveArtifact).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      uploadState: 'failed',
      error: 'drive down',
    });
  });

  it('succeeds on the automatic second archive attempt', async () => {
    let calls = 0;
    const archiveArtifact = vi.fn(() => {
      calls++;
      if (calls === 1) return Promise.reject(new Error('transient'));
      return Promise.resolve({ driveFileId: 'drive-2' });
    });
    const result = await enqueueQuizMediaUpload(
      job(),
      makeDeps({ archiveArtifact })
    );
    expect(result).toMatchObject({
      uploadState: 'uploaded',
      driveFileId: 'drive-2',
    });
  });

  it('serializes takes for one student so take n+1 cannot race take n', async () => {
    const order: string[] = [];
    const gate: { release: (() => void) | null } = { release: null };
    const deps = makeDeps({
      uploadBlob: vi.fn(async (storagePath: string) => {
        order.push(`start:${storagePath}`);
        if (storagePath.includes('art-1')) {
          await new Promise<void>((resolve) => {
            gate.release = resolve;
          });
        }
        order.push(`end:${storagePath}`);
      }),
    });

    const first = enqueueQuizMediaUpload(job({ artifactId: 'art-1' }), deps);
    const second = enqueueQuizMediaUpload(job({ artifactId: 'art-2' }), deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(order.filter((o) => o.startsWith('start'))).toHaveLength(1);
    gate.release?.();
    await Promise.all([first, second]);

    expect(order).toEqual([
      'start:quiz_response_media/sess-1/resp-1/art-1.webm',
      'end:quiz_response_media/sess-1/resp-1/art-1.webm',
      'start:quiz_response_media/sess-1/resp-1/art-2.webm',
      'end:quiz_response_media/sess-1/resp-1/art-2.webm',
    ]);
  });

  it('does not let one failed take block the next one', async () => {
    const deps = makeDeps({
      uploadBlob: vi.fn((storagePath: string) =>
        storagePath.includes('art-1')
          ? Promise.reject(new Error('network'))
          : Promise.resolve()
      ),
    });
    const first = await enqueueQuizMediaUpload(
      job({ artifactId: 'art-1' }),
      deps
    );
    const second = await enqueueQuizMediaUpload(
      job({ artifactId: 'art-2' }),
      deps
    );
    expect(first.uploadState).toBe('failed');
    expect(second.uploadState).toBe('uploaded');
  });
});

describe('waitForUploads', () => {
  it('resolves once every upload settles, even a rejected one', async () => {
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let done = false;
    const wait = waitForUploads(
      [slow, Promise.reject(new Error('x'))],
      5000
    ).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    finish();
    await wait;
    expect(done).toBe(true);
  });

  it('stops waiting at the cap', async () => {
    vi.useFakeTimers();
    try {
      const wait = waitForUploads([new Promise(() => undefined)], 8000);
      await vi.advanceTimersByTimeAsync(8000);
      await expect(wait).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns at once with nothing in flight', async () => {
    await expect(waitForUploads([], 8000)).resolves.toBeUndefined();
  });
});

describe('resendRecording', () => {
  const coded = (code: string) => Object.assign(new Error(code), { code });

  it('uploads again and archives', async () => {
    const deps = makeDeps();
    await expect(resendRecording(job(), deps)).resolves.toBe('sent');
    expect(deps.uploadBlob).toHaveBeenCalledTimes(1);
    expect(deps.archiveArtifact).toHaveBeenCalledWith(job());
  });

  it('archives when Storage already holds the recording', async () => {
    const deps = makeDeps({
      uploadBlob: vi.fn(() => Promise.reject(coded('storage/unauthorized'))),
    });
    await expect(resendRecording(job(), deps)).resolves.toBe('sent');
    expect(deps.archiveArtifact).toHaveBeenCalled();
  });

  it('refuses when the session or response is gone, and retries a missing object', async () => {
    const notFound = (message: string) =>
      Object.assign(new Error(message), { code: 'functions/not-found' });
    for (const message of [
      'Quiz session not found.',
      'Quiz response not found.',
    ]) {
      const deps = makeDeps({
        archiveArtifact: vi.fn(() => Promise.reject(notFound(message))),
      });
      await expect(resendRecording(job(), deps)).resolves.toBe('refused');
    }
    const missing = makeDeps({
      uploadBlob: vi.fn(() => Promise.reject(coded('storage/unauthorized'))),
      archiveArtifact: vi.fn(() =>
        Promise.reject(notFound('Recorded audio is no longer in Storage.'))
      ),
    });
    await expect(resendRecording(job(), missing)).resolves.toBe('retry');
  });

  it('keeps the recording and skips the archive when the upload fails on the network', async () => {
    const deps = makeDeps({
      uploadBlob: vi.fn(() =>
        Promise.reject(coded('storage/retry-limit-exceeded'))
      ),
    });
    await expect(resendRecording(job(), deps)).resolves.toBe('retry');
    expect(deps.archiveArtifact).not.toHaveBeenCalled();
  });

  it('stops when the server settled the recording as lost', async () => {
    const lost = Object.assign(new Error('gone'), {
      code: 'functions/deadline-exceeded',
      details: { artifactLost: true },
    });
    const deps = makeDeps({
      archiveArtifact: vi.fn(() => Promise.reject(lost)),
    });
    await expect(resendRecording(job(), deps)).resolves.toBe('refused');
  });

  it('tells a permanent server refusal from one worth retrying', async () => {
    const refused = makeDeps({
      archiveArtifact: vi.fn(() =>
        Promise.reject(coded('functions/resource-exhausted'))
      ),
    });
    await expect(resendRecording(job(), refused)).resolves.toBe('refused');
    const flaky = makeDeps({
      archiveArtifact: vi.fn(() => Promise.reject(coded('functions/internal'))),
    });
    await expect(resendRecording(job(), flaky)).resolves.toBe('retry');
  });
});

describe('createTurnInUploadGate', () => {
  const failed: QuizMediaUploadResult = {
    storagePath: 'p',
    uploadState: 'failed',
    error: 'net',
  };
  function actions(locked: boolean) {
    return {
      write: vi.fn(() => Promise.resolve(locked)),
      handOff: vi.fn(() => Promise.resolve()),
    };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('reports a take as uploading only while its bytes are being sent', async () => {
    const gate = createTurnInUploadGate();
    let finish: () => void = () => undefined;
    const run = gate.run(
      job(),
      () =>
        new Promise<QuizMediaUploadResult>((resolve) => {
          finish = () => resolve({ storagePath: 'p', uploadState: 'uploaded' });
        }),
      actions(false)
    );
    expect(gate.stateOf(job().artifactId)).toBe('uploading');
    expect(gate.stateOf('other')).toBeUndefined();
    finish();
    await run;
    expect(gate.stateOf(job().artifactId)).toBe('uploaded');
  });

  it('writes the state on an open attempt and never hands off', async () => {
    const gate = createTurnInUploadGate();
    const a = actions(false);
    await gate.run(job(), () => Promise.resolve(failed), a);
    expect(a.write).toHaveBeenCalledWith(job(), 'failed');
    expect(a.handOff).not.toHaveBeenCalled();
  });

  it('hands off any failure that lands on a locked attempt', async () => {
    const gate = createTurnInUploadGate();
    const a = actions(true);
    await gate.run(job(), () => Promise.resolve(failed), a);
    expect(a.handOff).toHaveBeenCalledWith(job());
  });

  it('does not hand off an upload that succeeds after lock', async () => {
    const gate = createTurnInUploadGate();
    const a = actions(true);
    await gate.run(
      job(),
      () => Promise.resolve({ storagePath: 'p', uploadState: 'uploaded' }),
      a
    );
    expect(a.handOff).not.toHaveBeenCalled();
  });

  it('waits for an in-flight upload, then turns in, and hands off a failure from the wait', async () => {
    const gate = createTurnInUploadGate();
    const a = actions(false);
    let fail: () => void = () => undefined;
    const upload = gate
      .run(
        job(),
        () =>
          new Promise<QuizMediaUploadResult>((resolve) => {
            fail = () => resolve(failed);
          }),
        a
      )
      .catch(() => undefined);
    const complete = vi.fn(() => Promise.resolve());
    const turnIn = gate.turnIn(complete, a, 8000);
    await flush();
    expect(complete).not.toHaveBeenCalled();
    fail();
    await upload;
    await turnIn;
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    // The failure stays pending through the turn-in, so it can show as lost.
    expect(a.write).not.toHaveBeenCalled();
    expect(a.handOff).toHaveBeenCalledWith(job());
  });

  it('writes a deferred failure back when the turn-in itself fails', async () => {
    const gate = createTurnInUploadGate();
    const a = actions(false);
    let fail: () => void = () => undefined;
    const upload = gate.run(
      job(),
      () =>
        new Promise<QuizMediaUploadResult>((resolve) => {
          fail = () => resolve(failed);
        }),
      a
    );
    const turnIn = gate.turnIn(
      () => Promise.reject(new Error('offline')),
      a,
      8000
    );
    fail();
    await upload;
    await expect(turnIn).rejects.toThrow('offline');
    await flush();
    expect(a.handOff).not.toHaveBeenCalled();
    expect(a.write).toHaveBeenCalledWith(job(), 'failed');
  });
});
