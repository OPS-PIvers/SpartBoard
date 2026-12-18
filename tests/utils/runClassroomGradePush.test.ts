import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Functions } from 'firebase/functions';

const pushMock =
  vi.fn<
    (
      functions: unknown,
      opts: { courseId: string; accessToken: string }
    ) => Promise<unknown>
  >();
vi.mock('@/utils/classroomGradePush', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/utils/classroomGradePush')>();
  return {
    ...actual,
    pushClassroomGradesForAssignment: (functions: unknown, opts: unknown) =>
      pushMock(functions, opts as { courseId: string; accessToken: string }),
  };
});
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));

import {
  isPushPermissionDenied,
  hasValidMaxPoints,
  runClassroomGradePush,
  type ClassroomGradePushAttachment,
  type ClassroomGradePushStatus,
} from '@/utils/runClassroomGradePush';

describe('isPushPermissionDenied', () => {
  it('is true for a Firebase callable permission-denied code', () => {
    expect(
      isPushPermissionDenied({ code: 'functions/permission-denied' })
    ).toBe(true);
    expect(isPushPermissionDenied({ code: 'permission-denied' })).toBe(true);
  });

  it('is false for a different string code', () => {
    expect(isPushPermissionDenied({ code: 'functions/unavailable' })).toBe(
      false
    );
  });

  it('is false (and does NOT throw) when code is a number', () => {
    expect(() => isPushPermissionDenied({ code: 403 })).not.toThrow();
    expect(isPushPermissionDenied({ code: 403 })).toBe(false);
  });

  it('is false for null, undefined, and non-objects', () => {
    expect(isPushPermissionDenied(null)).toBe(false);
    expect(isPushPermissionDenied(undefined)).toBe(false);
    expect(isPushPermissionDenied('permission-denied')).toBe(false);
    expect(isPushPermissionDenied(new Error('permission-denied'))).toBe(false);
  });
});

describe('hasValidMaxPoints', () => {
  it('is true only for a positive, finite number', () => {
    expect(hasValidMaxPoints(20)).toBe(true);
    expect(hasValidMaxPoints(0)).toBe(false);
    expect(hasValidMaxPoints(-5)).toBe(false);
    expect(hasValidMaxPoints(Number.NaN)).toBe(false);
    expect(hasValidMaxPoints(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

describe('runClassroomGradePush (multi-course fan-out)', () => {
  const fns = {} as unknown as Functions;
  const att = (id: string): ClassroomGradePushAttachment => ({
    courseId: `course-${id}`,
    itemId: `cw-${id}`,
    attachmentId: `att-${id}`,
    maxPoints: 20,
  });
  const FINAL = { sessionId: 's1', kind: 'quiz' as const };

  beforeEach(() => {
    pushMock.mockReset();
  });

  it('is a benign no-op (nothing-to-push, no token mint) for an empty attachment list', async () => {
    const requestToken = vi.fn<() => Promise<string>>();
    const phases: ClassroomGradePushStatus['phase'][] = [];
    const onError = vi.fn();

    await runClassroomGradePush({
      functions: fns,
      attachments: [],
      finalScores: FINAL,
      requestToken,
      onStatus: (s) => phases.push(s.phase),
      onError,
      logTag: 'test',
    });

    expect(requestToken).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(phases).toContain('nothing-to-push');
    expect(phases).not.toContain('start');
  });

  it('mints the token ONCE and pushes to every course, aggregating the counts', async () => {
    pushMock.mockResolvedValue({
      results: [{}],
      pushed: 1,
      skipped: 0,
      failed: 0,
    });
    const requestToken = vi
      .fn<() => Promise<string>>()
      .mockResolvedValue('tok');
    let pushedData: { pushed: number; failed: number } | null = null;

    await runClassroomGradePush({
      functions: fns,
      attachments: [att('A'), att('B')],
      finalScores: FINAL,
      requestToken,
      onStatus: (s) => {
        if (s.phase === 'pushed') {
          pushedData = s.data;
        }
      },
      onError: vi.fn(),
      logTag: 'test',
    });

    expect(requestToken).toHaveBeenCalledTimes(1);
    expect(pushMock).toHaveBeenCalledTimes(2);
    expect(pushMock.mock.calls[0][1].accessToken).toBe('tok');
    expect(pushMock.mock.calls[1][1].accessToken).toBe('tok');
    expect(pushMock.mock.calls.map((c) => c[1].courseId)).toEqual([
      'course-A',
      'course-B',
    ]);
    expect(pushedData).toMatchObject({ pushed: 2, failed: 0 });
  });

  it('collapses cross-course "skipped" so a student graded in one course is not double-counted as skipped by the others', async () => {
    pushMock
      .mockResolvedValueOnce({
        results: [{}, {}],
        pushed: 1,
        skipped: 1,
        failed: 0,
      })
      .mockResolvedValueOnce({
        results: [{}, {}],
        pushed: 1,
        skipped: 1,
        failed: 0,
      });
    const requestToken = vi
      .fn<() => Promise<string>>()
      .mockResolvedValue('tok');
    let pushedData: { pushed: number; skipped: number; failed: number } | null =
      null;

    await runClassroomGradePush({
      functions: fns,
      attachments: [att('A'), att('B')],
      finalScores: FINAL,
      requestToken,
      onStatus: (s) => {
        if (s.phase === 'pushed') {
          pushedData = s.data;
        }
      },
      onError: vi.fn(),
      logTag: 'test',
    });

    expect(pushedData).toMatchObject({ pushed: 2, skipped: 0, failed: 0 });
  });

  it('reports a partial failure: one course succeeds, another throws → pushed status carries unreachableCourses', async () => {
    pushMock
      .mockResolvedValueOnce({
        results: [{}],
        pushed: 1,
        skipped: 0,
        failed: 0,
      })
      .mockRejectedValueOnce({ code: 'functions/permission-denied' });
    const requestToken = vi
      .fn<() => Promise<string>>()
      .mockResolvedValue('tok');
    let pushedCount: number | null = null;
    let unreachable: number | undefined;
    const onError = vi.fn();

    await runClassroomGradePush({
      functions: fns,
      attachments: [att('A'), att('B')],
      finalScores: FINAL,
      requestToken,
      onStatus: (s) => {
        if (s.phase === 'pushed') {
          pushedCount = s.data.pushed;
          unreachable = s.unreachableCourses;
        }
      },
      onError,
      logTag: 'test',
    });

    expect(onError).not.toHaveBeenCalled();
    expect(pushedCount).toBe(1);
    expect(unreachable).toBe(1);
  });

  it('on an all-course failure, reports permissionDenied when ANY course was permission-denied (not just the last)', async () => {
    pushMock
      .mockRejectedValueOnce({ code: 'functions/permission-denied' })
      .mockRejectedValueOnce({ code: 'functions/unavailable' });
    const requestToken = vi
      .fn<() => Promise<string>>()
      .mockResolvedValue('tok');
    let errArg: { permissionDenied: boolean } | null = null;

    await runClassroomGradePush({
      functions: fns,
      attachments: [att('A'), att('B')],
      finalScores: FINAL,
      requestToken,
      onStatus: vi.fn(),
      onError: (e) => {
        errArg = e;
      },
      logTag: 'test',
    });

    expect(pushMock).toHaveBeenCalledTimes(2);
    expect(errArg).toMatchObject({ permissionDenied: true });
  });
});

describe('runClassroomGradePush (final scores, AB-389)', () => {
  const fns = {} as unknown as Functions;
  const attachments: ClassroomGradePushAttachment[] = [
    { courseId: 'c1', itemId: 'i1', attachmentId: 'a1', maxPoints: 20 },
  ];

  beforeEach(() => {
    pushMock.mockReset();
  });

  it('asks the server for final scores', async () => {
    pushMock.mockResolvedValue({
      results: [{ pseudonymUid: 'p', ok: true }],
      pushed: 1,
      skipped: 0,
      failed: 0,
      awaiting: 2,
    });
    let pushed: { awaiting?: number } | null = null;
    await runClassroomGradePush({
      functions: fns,
      attachments,
      finalScores: { sessionId: 's1', kind: 'va' },
      requestToken: () => Promise.resolve('tok'),
      onStatus: (s) => {
        if (s.phase === 'pushed') pushed = s.data;
      },
      onError: vi.fn(),
      logTag: 'test',
    });
    expect(pushMock.mock.calls[0][1]).toEqual({
      courseId: 'c1',
      itemId: 'i1',
      attachmentId: 'a1',
      accessToken: 'tok',
      maxPoints: 20,
      source: 'final-scores',
      sessionId: 's1',
      kind: 'va',
    });
    expect(pushed).toMatchObject({ pushed: 1, awaiting: 2 });
  });

  it('reports nothing to push when the server sends no grades', async () => {
    pushMock.mockResolvedValue({
      results: [],
      pushed: 0,
      skipped: 0,
      failed: 0,
      awaiting: 1,
    });
    const phases: ClassroomGradePushStatus['phase'][] = [];
    await runClassroomGradePush({
      functions: fns,
      attachments,
      finalScores: { sessionId: 's1', kind: 'quiz' },
      requestToken: () => Promise.resolve('tok'),
      onStatus: (s) => phases.push(s.phase),
      onError: vi.fn(),
      logTag: 'test',
    });
    expect(phases).toContain('nothing-to-push');
    expect(phases).not.toContain('pushed');
  });
});
