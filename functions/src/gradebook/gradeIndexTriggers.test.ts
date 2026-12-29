import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  stampTurnIn: vi.fn(),
  stampModificationLevel: vi.fn(),
  applyAttemptWrite: vi.fn(),
  applyDocWrite: vi.fn(),
  markPlcDirty: vi.fn(),
  heldAnswers: vi.fn(),
  heldKey: vi.fn(),
}));

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(
    vi.fn(() => ({})),
    { FieldValue: { serverTimestamp: vi.fn(), delete: vi.fn() } }
  ),
}));
vi.mock('../functionsInit', () => ({}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('../quizTurnIn', () => ({ stampTurnIn: mocks.stampTurnIn }));
vi.mock('../quizModificationStamp', () => ({
  stampModificationLevel: mocks.stampModificationLevel,
}));
vi.mock('../quizAttemptHistory', () => ({
  applyAttemptWrite: mocks.applyAttemptWrite,
  applyAttemptGradeWrite: vi.fn(),
}));
vi.mock('../markPlcAssessmentDirty', () => ({
  handleResponseWrite: mocks.markPlcDirty,
}));
vi.mock('../quizHeldAnswers', () => ({
  handleHeldAnswersResponse: mocks.heldAnswers,
  handleHeldAnswersKey: mocks.heldKey,
  PUBLISHED_KEY_DOC: 'published',
}));
vi.mock('./gradeIndexQueue', async (orig) => ({
  ...(await orig<typeof import('./gradeIndexQueue')>()),
  isGradeIndexEnabled: vi.fn().mockResolvedValue(true),
  markSessionDirty: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./gradeIndex', async (orig) => ({
  ...(await orig<typeof import('./gradeIndex')>()),
  isGradeIndexEnabled: vi.fn().mockResolvedValue(true),
  applyDocWrite: mocks.applyDocWrite,
  markSessionDirty: vi.fn().mockResolvedValue(undefined),
}));

import { CLASSLINK_FUNCTION_TIMEOUT_SECONDS } from '../classlinkShared';
import {
  gradeIndexMark,
  gradeIndexProjectGrade,
  gradeIndexProjection,
  handleQuizKeyWrite,
  handleQuizResponseWrite,
  handleVideoResponseWrite,
} from './gradeIndexTriggers';

const doc = (data: Record<string, unknown> | undefined) => ({
  exists: !!data,
  data: () => data,
});
const event = {
  params: { sessionId: 'qs1', docId: 'u1' },
  time: new Date().toISOString(),
  data: {
    before: doc(undefined),
    after: doc({ status: 'completed', studentUid: 'u1' }),
  },
};

describe('handleQuizResponseWrite', () => {
  beforeEach(() => {
    mocks.applyAttemptWrite.mockReset();
    mocks.applyDocWrite.mockReset();
    mocks.stampTurnIn.mockReset();
    mocks.stampTurnIn.mockImplementation((...a: unknown[]) => a[5]);
    mocks.stampModificationLevel.mockImplementation((...a: unknown[]) => a[3]);
    mocks.markPlcDirty.mockReset();
    mocks.markPlcDirty.mockResolvedValue(undefined);
    mocks.heldAnswers.mockReset();
    mocks.heldAnswers.mockResolvedValue(false);
  });

  it('still runs the index step, then fails the event when the attempt copy fails', async () => {
    mocks.applyAttemptWrite.mockRejectedValue(new Error('copy failed'));
    await expect(handleQuizResponseWrite(event)).rejects.toThrow('copy failed');
    expect(mocks.applyDocWrite).toHaveBeenCalledTimes(1);
  });

  it('drops a failure on an event older than the retry window', async () => {
    mocks.applyAttemptWrite.mockRejectedValue(new Error('copy failed'));
    await expect(
      handleQuizResponseWrite({
        ...event,
        time: '2020-01-01T00:00:00Z',
      })
    ).resolves.toBeUndefined();
  });

  it('retries a fresh stamp failure but drops a stale one', async () => {
    mocks.applyAttemptWrite.mockResolvedValue(undefined);
    mocks.stampTurnIn.mockRejectedValue(new Error('contention'));
    await expect(handleQuizResponseWrite(event)).rejects.toThrow('contention');
    expect(mocks.applyAttemptWrite).not.toHaveBeenCalled();
    await expect(
      handleQuizResponseWrite({
        ...event,
        time: '2020-01-01T00:00:00Z',
      })
    ).resolves.toBeUndefined();
    expect(mocks.applyAttemptWrite).toHaveBeenCalledTimes(1);
  });

  it('resolves when both steps succeed', async () => {
    mocks.applyAttemptWrite.mockResolvedValue(undefined);
    await expect(handleQuizResponseWrite(event)).resolves.toBeUndefined();
  });

  it('settles the held answers even when the grade work fails', async () => {
    mocks.applyAttemptWrite.mockRejectedValue(new Error('copy failed'));
    mocks.heldAnswers.mockRejectedValue(new Error('held failed'));
    await expect(handleQuizResponseWrite(event)).rejects.toThrow('copy failed');
    expect(mocks.heldAnswers).toHaveBeenCalledTimes(1);
  });

  it('retries a fresh held-answers failure', async () => {
    mocks.heldAnswers.mockRejectedValue(new Error('held failed'));
    await expect(handleQuizResponseWrite(event)).rejects.toThrow('held failed');
    expect(mocks.applyDocWrite).toHaveBeenCalledTimes(1);
  });

  it('hands the PLC mark the written response, not the stamped one', async () => {
    mocks.stampTurnIn.mockResolvedValue({ status: 'completed', turnIn: {} });
    await handleQuizResponseWrite(event);
    expect(mocks.markPlcDirty).toHaveBeenCalledTimes(1);
    expect(mocks.markPlcDirty.mock.calls[0][1]).toBe('qs1');
    expect(mocks.markPlcDirty.mock.calls[0][2]).toBe(event.data);
    expect(mocks.markPlcDirty.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.stampModificationLevel.mock.invocationCallOrder.at(-1) ?? 0
    );
  });

  it('waits for the PLC mark before failing on a stamp error', async () => {
    let finishMark = () => {};
    mocks.markPlcDirty.mockReturnValue(
      new Promise<void>((resolve) => (finishMark = resolve))
    );
    mocks.stampTurnIn.mockRejectedValue(new Error('contention'));
    let settled = false;
    const run = handleQuizResponseWrite(event).finally(() => (settled = true));
    run.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(settled).toBe(false);
    finishMark();
    await expect(run).rejects.toThrow('contention');
  });

  it('never retries the grade work because the PLC mark failed', async () => {
    mocks.markPlcDirty.mockRejectedValue(new Error('plc down'));
    await expect(handleQuizResponseWrite(event)).resolves.toBeUndefined();
    expect(mocks.applyAttemptWrite).toHaveBeenCalledTimes(1);
    expect(mocks.applyDocWrite).toHaveBeenCalledTimes(1);
  });
});

describe('handleQuizKeyWrite', () => {
  const write = (keyDoc: string, after: Record<string, unknown> | undefined) =>
    handleQuizKeyWrite({
      params: { uid: 't1', assignmentId: 'qs1', keyDoc },
      time: new Date().toISOString(),
      data: { before: doc({}), after: doc(after) },
    });
  beforeEach(() => {
    mocks.heldKey.mockReset();
  });

  it('settles the class when the published key changes', async () => {
    await write('published', { revealedAnswers: {} });
    expect(mocks.heldKey.mock.calls[0].slice(1)).toEqual(['t1', 'qs1']);
    mocks.heldKey.mockRejectedValue(new Error('contention'));
    await expect(write('published', {})).rejects.toThrow('contention');
  });

  it('settles nothing for the grading key or a deleted one', async () => {
    await write('answers', {});
    await write('published', undefined);
    expect(mocks.heldKey).not.toHaveBeenCalled();
  });
});

describe('handleVideoResponseWrite', () => {
  beforeEach(() => {
    mocks.stampTurnIn.mockReset();
    mocks.applyDocWrite.mockReset();
  });

  it('fails the event, and skips the index step, when the stamp fails so the trigger retries', async () => {
    mocks.stampTurnIn.mockRejectedValue(new Error('contention'));
    await expect(handleVideoResponseWrite(event)).rejects.toThrow('contention');
    expect(mocks.applyDocWrite).not.toHaveBeenCalled();
  });
});

describe('roster-checked trigger timeouts', () => {
  it('give every ClassLink-checking trigger room for the full read budget', () => {
    for (const fn of [
      gradeIndexProjectGrade,
      gradeIndexProjection,
      gradeIndexMark,
    ]) {
      expect(
        (fn as unknown as { __endpoint: { timeoutSeconds?: number } })
          .__endpoint.timeoutSeconds
      ).toBeGreaterThanOrEqual(CLASSLINK_FUNCTION_TIMEOUT_SECONDS);
    }
  });
});
