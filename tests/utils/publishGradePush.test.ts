/* eslint-disable @typescript-eslint/require-await -- mock handlers return
   Promise-shaped values without awaiting, matching the async production APIs. */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Functions } from 'firebase/functions';

const sessionDocs = new Map<string, Record<string, unknown> | undefined>();
const firestoreErrors = {
  getDoc: null as Error | null,
};

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...segs: string[]) => ({ path: segs.join('/') }),
  doc: (_db: unknown, ...segs: string[]) => ({ path: segs.join('/') }),
  getDoc: async (ref: { path: string }) => {
    if (firestoreErrors.getDoc) throw firestoreErrors.getDoc;
    const data = sessionDocs.get(ref.path);
    return { exists: () => data !== undefined, data: () => data };
  },
}));

const callableCalls: Array<{ name: string; args: unknown }> = [];
const callableData = new Map<string, unknown>();
const callableErrors = new Map<string, unknown>();

vi.mock('firebase/functions', () => ({
  httpsCallable:
    (_functions: unknown, name: string) => async (args: unknown) => {
      callableCalls.push({ name, args });
      if (callableErrors.has(name)) throw callableErrors.get(name);
      return { data: callableData.get(name) };
    },
}));

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));

import {
  runPublishGradePush,
  CLASSROOM_PUSH_SKIPPED_NO_TOKEN,
  CLASSROOM_FINAL_PUSH_PERMISSION_DENIED,
} from '@/utils/publishGradePush';
import { GRADE_PUSH_GENERIC_ERROR_MESSAGE } from '@/utils/runClassroomGradePush';
import type { ClassroomAttachmentLink } from '@/types';

const fns = {} as unknown as Functions;

const toasts: Array<{ message: string; type: string }> = [];
const addToast = (message: string, type: string) =>
  toasts.push({ message, type });

const ATTACHMENT: ClassroomAttachmentLink = {
  courseId: 'C1',
  itemId: 'I1',
  attachmentId: 'ATT1',
  maxPoints: 20,
  ownsCourseWork: true,
};

beforeEach(() => {
  sessionDocs.clear();
  callableCalls.length = 0;
  callableData.clear();
  callableErrors.clear();
  firestoreErrors.getDoc = null;
  toasts.length = 0;
});

function baseOpts() {
  return {
    functions: fns,
    addToast,
    kind: 'quiz' as const,
    sessionId: 'S1',
    classroomFinalAttachments: [] as ClassroomAttachmentLink[],
    classroomToken: null as string | null,
  };
}

describe('runPublishGradePush', () => {
  it('pushes FINAL grades to Google Classroom when linked + a token is present', async () => {
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [{}],
      pushed: 1,
      skipped: 0,
      failed: 0,
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [ATTACHMENT],
      classroomToken: 'tok',
    });

    const call = callableCalls.find(
      (c) => c.name === 'pushClassroomFinalGradesForAssignment'
    );
    expect(call).toBeDefined();
    expect(call?.args).toMatchObject({
      courseId: 'C1',
      itemId: 'I1',
      attachmentId: 'ATT1',
      accessToken: 'tok',
      maxPoints: 20,
      source: 'final-scores',
      sessionId: 'S1',
      kind: 'quiz',
    });
    expect(call?.args).not.toHaveProperty('grades');
    expect(toasts.some((t) => t.type === 'success')).toBe(true);
  });

  it('fans the FINAL push out to EVERY linked course and aggregates the result', async () => {
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [{}],
      pushed: 1,
      skipped: 0,
      failed: 0,
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [
        ATTACHMENT,
        {
          courseId: 'C2',
          itemId: 'I2',
          attachmentId: 'ATT2',
          maxPoints: 20,
          ownsCourseWork: true,
        },
      ],
      classroomToken: 'tok',
    });

    const gcCalls = callableCalls.filter(
      (c) => c.name === 'pushClassroomFinalGradesForAssignment'
    );
    expect(gcCalls).toHaveLength(2);
    expect(
      gcCalls.map((c) => (c.args as { courseId: string }).courseId)
    ).toEqual(['C1', 'C2']);
    const successes = toasts.filter((t) => t.type === 'success');
    expect(successes).toHaveLength(1);
  });

  it('does not double-count cross-course "skipped" in the fan-out success toast', async () => {
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [{}, {}],
      pushed: 1,
      skipped: 1,
      failed: 0,
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [
        ATTACHMENT,
        {
          courseId: 'C2',
          itemId: 'I2',
          attachmentId: 'ATT2',
          maxPoints: 20,
          ownsCourseWork: true,
        },
      ],
      classroomToken: 'tok',
    });

    const success = toasts.find((t) => t.type === 'success');
    expect(success).toBeDefined();
    expect(success?.message).toContain('Pushed 2 grades');
    expect(success?.message).not.toMatch(/skipped/i);
  });

  it('reports "couldn’t reach" when one course in the fan-out is unreachable but another succeeds', async () => {
    callableErrors.set('pushClassroomFinalGradesForAssignment', {
      code: 'functions/unavailable',
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [
        ATTACHMENT,
        {
          courseId: 'C2',
          itemId: 'I2',
          attachmentId: 'ATT2',
          maxPoints: 20,
          ownsCourseWork: true,
        },
      ],
      classroomToken: 'tok',
    });

    expect(
      callableCalls.filter(
        (c) => c.name === 'pushClassroomFinalGradesForAssignment'
      )
    ).toHaveLength(2);
    expect(
      toasts.find(
        (t) =>
          t.message === GRADE_PUSH_GENERIC_ERROR_MESSAGE && t.type === 'error'
      )
    ).toBeDefined();
  });

  it('skips GC with a clear note when linked but no token was minted (no callable)', async () => {
    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [ATTACHMENT],
      classroomToken: null,
    });

    expect(
      callableCalls.some(
        (c) => c.name === 'pushClassroomFinalGradesForAssignment'
      )
    ).toBe(false);
    expect(
      toasts.find((t) => t.message === CLASSROOM_PUSH_SKIPPED_NO_TOKEN)
    ).toBeDefined();
  });

  it('pushes to Schoology when the SESSION doc carries an ltiAttachment', async () => {
    sessionDocs.set('quiz_sessions/S1', {
      ltiAttachment: { resourceLinkId: 'R1' },
    });
    callableData.set('ltiPushGradesForAssignmentV1', {
      results: [],
      pushed: 1,
      total: 1,
    });

    await runPublishGradePush(baseOpts());

    const call = callableCalls.find(
      (c) => c.name === 'ltiPushGradesForAssignmentV1'
    );
    expect(call).toBeDefined();
    expect(call?.args).toMatchObject({
      sessionId: 'S1',
      kind: 'quiz',
      source: 'final-scores',
    });
    expect(toasts.some((t) => t.type === 'success')).toBe(true);
  });

  it('pushes to BOTH Classroom and Schoology when both are linked', async () => {
    sessionDocs.set('quiz_sessions/S1', {
      ltiAttachment: { resourceLinkId: 'R1' },
    });
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [],
      pushed: 1,
      skipped: 0,
      failed: 0,
    });
    callableData.set('ltiPushGradesForAssignmentV1', {
      results: [],
      pushed: 1,
      total: 1,
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [ATTACHMENT],
      classroomToken: 'tok',
    });

    expect(
      callableCalls.some(
        (c) => c.name === 'pushClassroomFinalGradesForAssignment'
      )
    ).toBe(true);
    expect(
      callableCalls.some((c) => c.name === 'ltiPushGradesForAssignmentV1')
    ).toBe(true);
  });

  it('is a near no-op for a non-LMS assignment (no callables, no toasts)', async () => {
    await runPublishGradePush(baseOpts());
    expect(callableCalls).toHaveLength(0);
    expect(toasts).toHaveLength(0);
  });

  it('SILENTLY skips GC when there are no final-eligible attachments (student-initiated / flag off)', async () => {
    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [],
      classroomToken: 'tok',
    });
    expect(
      callableCalls.some(
        (c) => c.name === 'pushClassroomFinalGradesForAssignment'
      )
    ).toBe(false);
    expect(toasts).toHaveLength(0);
  });

  it('reports a permission-denied GC failure as an error toast and does NOT throw', async () => {
    callableErrors.set('pushClassroomFinalGradesForAssignment', {
      code: 'functions/permission-denied',
    });

    await expect(
      runPublishGradePush({
        ...baseOpts(),
        classroomFinalAttachments: [ATTACHMENT],
        classroomToken: 'tok',
      })
    ).resolves.toBeUndefined();

    expect(
      toasts.find(
        (t) =>
          t.message === CLASSROOM_FINAL_PUSH_PERMISSION_DENIED &&
          t.type === 'error'
      )
    ).toBeDefined();
  });

  it('reports a partial GC push (failed > 0) as an error toast', async () => {
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [{}, {}, {}, {}],
      pushed: 2,
      skipped: 1,
      failed: 1,
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [ATTACHMENT],
      classroomToken: 'tok',
    });

    expect(toasts.some((t) => t.type === 'error')).toBe(true);
  });

  it('surfaces a generic GC error toast for a non-permission failure', async () => {
    callableErrors.set('pushClassroomFinalGradesForAssignment', {
      code: 'functions/internal',
    });

    await runPublishGradePush({
      ...baseOpts(),
      classroomFinalAttachments: [ATTACHMENT],
      classroomToken: 'tok',
    });

    expect(
      toasts.find(
        (t) =>
          t.message === GRADE_PUSH_GENERIC_ERROR_MESSAGE && t.type === 'error'
      )
    ).toBeDefined();
  });

  it('degrades to "not linked" (no Schoology push) when the session read fails — GC still pushes', async () => {
    firestoreErrors.getDoc = new Error('firestore down');
    callableData.set('pushClassroomFinalGradesForAssignment', {
      results: [],
      pushed: 1,
      skipped: 0,
      failed: 0,
    });

    await expect(
      runPublishGradePush({
        ...baseOpts(),
        classroomFinalAttachments: [ATTACHMENT],
        classroomToken: 'tok',
      })
    ).resolves.toBeUndefined();

    expect(
      callableCalls.some(
        (c) => c.name === 'pushClassroomFinalGradesForAssignment'
      )
    ).toBe(true);
    expect(
      callableCalls.some((c) => c.name === 'ltiPushGradesForAssignmentV1')
    ).toBe(false);
  });

  it('reports a Schoology push error as its own toast (non-fatal)', async () => {
    sessionDocs.set('quiz_sessions/S1', {
      ltiAttachment: { resourceLinkId: 'R1' },
    });
    callableErrors.set('ltiPushGradesForAssignmentV1', {
      code: 'functions/unavailable',
    });

    await expect(runPublishGradePush(baseOpts())).resolves.toBeUndefined();
    expect(toasts.some((t) => t.type === 'error')).toBe(true);
  });
});
