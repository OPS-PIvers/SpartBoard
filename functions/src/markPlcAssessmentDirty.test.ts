import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(() => 'SERVER_TS') },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: (_opts: unknown, handler: unknown) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('./recomputePlcAssessments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./recomputePlcAssessments')>()),
  recomputeOnePlcAssessment: vi.fn(() => Promise.resolve()),
}));

import * as logger from 'firebase-functions/logger';
import { recomputeOnePlcAssessment } from './recomputePlcAssessments';
import {
  ensureAssessment,
  markDirty,
  markPlcAssessmentDirtyOnFlashcardProgress,
  markPlcAssessmentDirtyOnFlashcardSession,
  markPlcAssessmentDirtyOnFlashcardSet,
  markPlcAssessmentDirtyOnQuizGrade,
  markPlcAssessmentDirtyOnSession,
  markPlcAssessmentDirtyOnSyncedQuiz,
  markPlcAssessmentDirtyOnVideoResponse,
  markPlcAssessmentDirtyOnVideoSession,
  parseLinkedFlashcardSession,
  parseLinkedSession,
  parseLinkedVideoSession,
} from './markPlcAssessmentDirty';
import { handleQuizResponseWrite } from './gradebook/gradeIndexTriggers';
import { __resetGradeIndexEnabledCache } from './gradebook/gradeIndex';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';
import * as admin from './firebaseAdmin';

type Db = Parameters<typeof markDirty>[0];
type Handler = (event: {
  params: Record<string, string>;
  data?: {
    before: { exists: boolean; data: () => StubData | undefined };
    after: { exists: boolean; data: () => StubData | undefined };
  };
}) => Promise<void>;

const onSession = markPlcAssessmentDirtyOnSession as unknown as Handler;
const onResponse: Handler = (event) =>
  handleQuizResponseWrite({
    ...event,
    params: { ...event.params, docId: event.params.responseKey },
  });
const onGrade = markPlcAssessmentDirtyOnQuizGrade as unknown as Handler;
const recompute = vi.mocked(recomputeOnePlcAssessment);

const NOW = 1_700_000_000_000;

const linkedSession: StubData = {
  teacherUid: 'tA',
  quizId: 'quiz-a',
  quizTitle: 'Unit 4 CFA',
  status: 'active',
  plcId: 'plc-1',
  syncGroupId: 'grp-1',
  publicQuestions: [],
};

function snap(data: StubData | null) {
  return { exists: data !== null, data: () => data ?? undefined };
}

function sessionEvent(before: StubData | null, after: StubData | null) {
  return {
    params: { sessionId: 'sess-a' },
    data: { before: snap(before), after: snap(after) },
  };
}

function responseEvent(before: StubData | null, after: StubData | null) {
  return {
    params: { sessionId: 'sess-a', responseKey: 'r1' },
    data: { before: snap(before), after: snap(after) },
  };
}

let stub: ReturnType<typeof makeStubFirestore>;

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  recompute.mockClear();
  __resetGradeIndexEnabledCache();
  stub = makeStubFirestore({
    'quiz_sessions/sess-a': linkedSession,
    'plcs/plc-1': { memberUids: ['tA'], members: { tA: { status: 'active' } } },
  });
  vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
});

describe('parseLinkedSession', () => {
  it('returns null without plcId + syncGroupId', () => {
    expect(parseLinkedSession({ plcId: 'p' })).toBeNull();
    expect(parseLinkedSession({ syncGroupId: 'g' })).toBeNull();
    expect(parseLinkedSession(undefined)).toBeNull();
    for (const syncGroupId of [
      'a/assessments/b',
      '..',
      '.',
      '__x__',
      'g'.repeat(300),
    ]) {
      expect(parseLinkedSession({ ...linkedSession, syncGroupId })).toBeNull();
    }
    expect(
      parseLinkedSession({ ...linkedSession, plcId: 'p/assessments/q' })
    ).toBeNull();
    expect(parseLinkedSession(linkedSession)).toMatchObject({
      plcId: 'plc-1',
      syncGroupId: 'grp-1',
      scorePublishedAt: null,
    });
  });
});

describe('ensureAssessment', () => {
  const session = parseLinkedSession(linkedSession)!;

  it('creates assessments/{syncGroupId} already dirty when none is live', async () => {
    const result = await ensureAssessment(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW
    );
    expect(result).toEqual({ id: 'grp-1', created: true });
    expect(stub.get('plcs/plc-1/assessments/grp-1')).toEqual({
      id: 'grp-1',
      title: 'Unit 4 CFA',
      kind: 'quiz',
      syncGroupId: 'grp-1',
      status: 'active',
      createdBy: 'tA',
      createdAt: 'SERVER_TS',
      updatedAt: 'SERVER_TS',
      sourceQuizId: 'quiz-a',
      dirtyAt: NOW,
    });
  });

  it('defaults the title when the session has none', async () => {
    await ensureAssessment(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      { ...session, quizTitle: '' },
      NOW
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.title).toBe(
      'Untitled assessment'
    );
  });

  it('picks the smallest live id when several match and ignores tombstones', async () => {
    stub.store.set('plcs/plc-1/assessments/zzz', { syncGroupId: 'grp-1' });
    stub.store.set('plcs/plc-1/assessments/mmm', { syncGroupId: 'grp-1' });
    stub.store.set('plcs/plc-1/assessments/aaa', {
      syncGroupId: 'grp-1',
      deletedAt: 5,
    });
    const result = await ensureAssessment(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW
    );
    expect(result).toEqual({ id: 'mmm', created: false });
    expect(stub.has('plcs/plc-1/assessments/grp-1')).toBe(false);
  });

  it('creates nothing for a removed member or an outsider', async () => {
    stub.store.set('plcs/plc-1', {
      memberUids: ['tA'],
      members: { tA: { status: 'removed' } },
    });
    expect(
      await ensureAssessment(
        stub.db as unknown as Db,
        'plc-1',
        'grp-1',
        session
      )
    ).toBeNull();
    expect(
      await ensureAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1', {
        ...session,
        teacherUid: 'outsider',
      })
    ).toBeNull();
    expect(stub.has('plcs/plc-1/assessments/grp-1')).toBe(false);
  });

  it('swallows ALREADY_EXISTS from a concurrent create', async () => {
    stub.hooks.beforeWrite = (op, path) => {
      if (op === 'create') {
        stub.hooks.beforeWrite = undefined;
        stub.store.set(path, { syncGroupId: 'grp-1', dirtyAt: 1 });
      }
    };
    const result = await ensureAssessment(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW
    );
    expect(result).toEqual({ id: 'grp-1', created: false });
  });
});

describe('markDirty', () => {
  const session = parseLinkedSession(linkedSession)!;

  it('writes one mark while unclaimed, and a newer one after a recompute claims it', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await markDirty(stub.db as unknown as Db, 'plc-1', 'grp-1', session, NOW);
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    await markDirty(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW + 5
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: -NOW,
    });
    await markDirty(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW + 6
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW + 6);
  });

  it('does not create an assessment for a session whose owner left the PLC', async () => {
    stub.store.set('plcs/plc-1', { memberUids: [], members: {} });
    const id = await markDirty(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW
    );
    expect(id).toBeNull();
    expect(stub.has('plcs/plc-1/assessments/grp-1')).toBe(false);
  });

  it('creates the assessment when missing', async () => {
    const id = await markDirty(
      stub.db as unknown as Db,
      'plc-1',
      'grp-1',
      session,
      NOW
    );
    expect(id).toBe('grp-1');
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });
});

describe('quiz response writes', () => {
  it('marks dirty on create, completion, and score changes only', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    const draft = { status: 'in-progress', score: null, answers: [] };

    await onResponse(
      responseEvent(draft, { ...draft, answers: [{ questionId: 'q1' }] })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();

    await onResponse(responseEvent(draft, { ...draft, status: 'completed' }));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onResponse(
      responseEvent(
        { ...draft, status: 'completed' },
        { ...draft, status: 'completed', score: 80 }
      )
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onResponse(responseEvent(null, draft));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onResponse(responseEvent(draft, null));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });

  it('marks dirty when a completed response is rescanned or graded without a score change', async () => {
    const done = {
      status: 'completed',
      score: null,
      answers: [{ questionId: 'q1', answer: 'B' }],
    };
    const reset = () =>
      stub.store.set('plcs/plc-1/assessments/grp-1', {
        syncGroupId: 'grp-1',
        dirtyAt: null,
      });

    reset();
    await onResponse(responseEvent(done, { ...done }));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();

    await onResponse(
      responseEvent(done, {
        ...done,
        answers: [{ questionId: 'q1', answer: 'A' }],
      })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    reset();
    await onResponse(
      responseEvent(done, { ...done, grading: { q1: { pointsAwarded: 1 } } })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });

  it('does nothing for a session without PLC linkage', async () => {
    stub.store.set('quiz_sessions/sess-a', {
      teacherUid: 'tA',
      status: 'active',
    });
    await onResponse(responseEvent(null, { status: 'completed' }));
    expect(stub.writes.filter((w) => w.path.startsWith('plcs/'))).toEqual([]);
  });

  it('never fails the event when the PLC read fails', async () => {
    const failed = vi.fn();
    stub.hooks.beforeQuery = (label) => {
      if (!label.startsWith('plcs/')) return;
      failed();
      throw new Error('firestore down');
    };
    await expect(
      onResponse(responseEvent(null, { status: 'completed' }))
    ).resolves.toBeUndefined();
    expect(failed).toHaveBeenCalled();
  });

  it('marks dirty on a submission while the gradebook index is switched off', async () => {
    stub.store.set('admin_settings/gradebook_index', { enabled: false });
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onResponse(
      responseEvent({ status: 'in-progress' }, { status: 'completed' })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(
      stub.writes.filter((w) => w.path.startsWith('grade_index/'))
    ).toEqual([]);
  });

  it('still marks dirty, and still asks for a retry, when a stamp fails', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    stub.db.runTransaction = () => Promise.reject(new Error('contention'));
    await expect(
      onResponse(
        responseEvent({ status: 'in-progress' }, { status: 'completed' })
      )
    ).rejects.toThrow('contention');
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });
});

describe('markPlcAssessmentDirtyOnQuizGrade', () => {
  it('marks dirty when only the grade doc changes', async () => {
    const reset = () =>
      stub.store.set('plcs/plc-1/assessments/grp-1', {
        syncGroupId: 'grp-1',
        dirtyAt: null,
      });
    const grade = { score: 50, attempt: 1, updatedAt: NOW - 5 };

    reset();
    await onGrade(responseEvent(grade, { ...grade }));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();

    await onGrade(responseEvent(grade, { ...grade, score: 25 }));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);

    reset();
    await onGrade(responseEvent(grade, null));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });
});

describe('markPlcAssessmentDirtyOnSession', () => {
  it('creates the assessment and recomputes immediately when a session is first linked', async () => {
    await onSession(sessionEvent(null, linkedSession));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(recompute).toHaveBeenCalledWith(stub.db, 'plc-1', 'grp-1');
  });

  it('only marks dirty on an unrelated session update', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, currentQuestionIndex: 3 })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(recompute).not.toHaveBeenCalled();
  });

  it('recomputes immediately when scores publish or the session ends', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: 1,
    });
    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, scorePublishedAt: NOW })
    );
    expect(recompute).toHaveBeenCalledTimes(1);

    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, status: 'ended' })
    );
    expect(recompute).toHaveBeenCalledTimes(2);

    await onSession(
      sessionEvent(
        { ...linkedSession, status: 'ended' },
        { ...linkedSession, status: 'ended' }
      )
    );
    expect(recompute).toHaveBeenCalledTimes(2);
  });

  it('recomputes the old pair when the PLC link is removed, without creating an assessment', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    const { plcId: _plcId, ...unlinked } = linkedSession;
    void _plcId;
    await onSession(sessionEvent(linkedSession, unlinked));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(recompute).toHaveBeenCalledWith(stub.db, 'plc-1', 'grp-1');
  });

  it('handles a delete of a linked session whose assessment is already gone', async () => {
    await onSession(sessionEvent(linkedSession, null));
    expect(stub.has('plcs/plc-1/assessments/grp-1')).toBe(false);
    expect(recompute).not.toHaveBeenCalled();
  });

  it('touches both pairs when a session moves between PLCs', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    stub.store.set('plcs/plc-2', { memberUids: ['tA'] });
    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, plcId: 'plc-2' })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(stub.get('plcs/plc-2/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(recompute).toHaveBeenCalledTimes(2);
  });

  it('ignores sessions that were never linked', async () => {
    await onSession(sessionEvent({ status: 'active' }, { status: 'ended' }));
    expect(stub.writes).toEqual([]);
    expect(recompute).not.toHaveBeenCalled();
  });

  it('resets unfinished-attempt counts after a finished inline recompute only', async () => {
    const failPath = 'plc_recompute_failures/plc-1/recompute_failures/grp-1';
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    stub.store.set(failPath, { attempts: 2, lastMark: 5 });
    recompute.mockRejectedValueOnce(new Error('boom'));
    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, status: 'ended' })
    );
    expect(stub.get(failPath)?.attempts).toBe(2);

    await onSession(
      sessionEvent(linkedSession, { ...linkedSession, status: 'ended' })
    );
    expect(stub.has(failPath)).toBe(false);
  });

  it('never throws when the recompute fails', async () => {
    recompute.mockRejectedValueOnce(new Error('boom'));
    await expect(
      onSession(sessionEvent(null, linkedSession))
    ).resolves.toBeUndefined();
  });
});

describe('Flashcards check triggers', () => {
  const onFcSession =
    markPlcAssessmentDirtyOnFlashcardSession as unknown as Handler;
  const onFcProgress =
    markPlcAssessmentDirtyOnFlashcardProgress as unknown as Handler;
  const check: StubData = {
    kind: 'check',
    checkMode: 'write',
    teacherUid: 'tA',
    setId: 'set-a',
    title: 'Unit 4 vocab',
    status: 'active',
    plcId: 'plc-1',
    syncGroupId: 'set-origin',
  };
  const progressEvent = (before: StubData | null, after: StubData | null) => ({
    params: { sessionId: 'fc-a', studentUid: 's1' },
    data: { before: snap(before), after: snap(after) },
  });

  it('only links check sessions', () => {
    expect(parseLinkedFlashcardSession({ ...check, kind: 'study' })).toBeNull();
    expect(parseLinkedFlashcardSession({ ...check, plcId: '' })).toBeNull();
    expect(parseLinkedFlashcardSession(check)).toMatchObject({
      kind: 'flashcard-check',
      plcId: 'plc-1',
      syncGroupId: 'set-origin',
      quizTitle: 'Unit 4 vocab',
    });
  });

  it('creates a flashcard-check assessment with no quiz pointer', async () => {
    await onFcSession(sessionEvent(null, check));
    expect(stub.get('plcs/plc-1/assessments/set-origin')).toEqual({
      id: 'set-origin',
      title: 'Unit 4 vocab',
      kind: 'flashcard-check',
      syncGroupId: 'set-origin',
      status: 'active',
      createdBy: 'tA',
      createdAt: 'SERVER_TS',
      updatedAt: 'SERVER_TS',
      dirtyAt: NOW,
    });
    expect(recompute).toHaveBeenCalledWith(stub.db, 'plc-1', 'set-origin');
  });

  it('ignores study sessions and unlinked checks', async () => {
    await onFcSession(sessionEvent(null, { ...check, kind: 'study' }));
    await onFcSession(sessionEvent(null, { ...check, plcId: undefined }));
    expect(stub.get('plcs/plc-1/assessments/set-origin')).toBeUndefined();
  });

  it('marks dirty on a submit, a regrade and a reset, not on study writes', async () => {
    stub.store.set('flashcard_sessions/fc-a', check);
    const clean = () =>
      stub.store.set('plcs/plc-1/assessments/set-origin', {
        syncGroupId: 'set-origin',
        dirtyAt: null,
      });
    const dirtyAt = () =>
      stub.get('plcs/plc-1/assessments/set-origin')?.dirtyAt;
    const studying = { round: 1, cards: {} };
    const submitted = {
      ...studying,
      submittedAt: NOW,
      score: 3,
      total: 4,
      answerLog: [{ cardId: 'c1', correct: false }],
    };

    clean();
    await onFcProgress(progressEvent(studying, { ...studying, round: 2 }));
    expect(dirtyAt()).toBeNull();

    await onFcProgress(progressEvent(studying, submitted));
    expect(dirtyAt()).toBe(NOW);

    clean();
    await onFcProgress(
      progressEvent(submitted, {
        ...submitted,
        answerLog: [{ cardId: 'c1', correct: true }],
      })
    );
    expect(dirtyAt()).toBe(NOW);

    clean();
    await onFcProgress(progressEvent(submitted, null));
    expect(dirtyAt()).toBe(NOW);

    clean();
    await onFcProgress(progressEvent(null, studying));
    expect(dirtyAt()).toBeNull();
  });

  it('skips progress on an unlinked session', async () => {
    stub.store.set('flashcard_sessions/fc-a', { ...check, plcId: undefined });
    await onFcProgress(
      progressEvent(null, { submittedAt: NOW, score: 1, total: 1 })
    );
    expect(stub.get('plcs/plc-1/assessments/set-origin')).toBeUndefined();
  });

  it('marks dirty when the set’s tags change, not on other set edits', async () => {
    const onFcSet = markPlcAssessmentDirtyOnFlashcardSet as unknown as Handler;
    stub.store.set('flashcard_sessions/fc-a', check);
    stub.store.set('plcs/plc-1/assessments/set-origin', {
      syncGroupId: 'set-origin',
      dirtyAt: null,
    });
    const setEvent = (before: StubData, after: StubData) => ({
      params: { uid: 'tA', setId: 'set-a' },
      data: { before: snap(before), after: snap(after) },
    });
    const dirtyAt = () =>
      stub.get('plcs/plc-1/assessments/set-origin')?.dirtyAt;

    await onFcSet(setEvent({ title: 'A' }, { title: 'B' }));
    expect(dirtyAt()).toBeNull();

    await onFcSet(
      setEvent({ title: 'B' }, { title: 'B', targets: [{ id: 'mn:WL.1' }] })
    );
    expect(dirtyAt()).toBe(NOW);
  });

  it('never recreates a deleted assessment on a set tag edit', async () => {
    const onFcSet = markPlcAssessmentDirtyOnFlashcardSet as unknown as Handler;
    stub.store.set('flashcard_sessions/fc-a', check);
    await onFcSet({
      params: { uid: 'tA', setId: 'set-a' },
      data: {
        before: snap({ title: 'B', targets: [{ id: 'mn:WL.1' }] }),
        after: snap(null),
      },
    });
    expect(stub.get('plcs/plc-1/assessments/set-origin')).toBeUndefined();
  });
});

describe('video activity triggers', () => {
  const onVideoSession =
    markPlcAssessmentDirtyOnVideoSession as unknown as Handler;
  const onVideoResponse =
    markPlcAssessmentDirtyOnVideoResponse as unknown as Handler;
  const videoSession: StubData = {
    teacherUid: 'tA',
    activityId: 'act-a',
    activityTitle: 'Cell video',
    status: 'active',
    plcId: 'plc-1',
    syncGroupId: 'grp-1',
  };

  it('parses the link fields with the activity id and title', () => {
    expect(parseLinkedVideoSession({ plcId: 'p' })).toBeNull();
    expect(parseLinkedVideoSession(videoSession)).toMatchObject({
      kind: 'video-activity',
      quizId: 'act-a',
      quizTitle: 'Cell video',
    });
  });

  it('creates a dirty video assessment when a linked session appears', async () => {
    await onVideoSession(sessionEvent(null, videoSession));
    expect(stub.get('plcs/plc-1/assessments/grp-1')).toMatchObject({
      kind: 'video-activity',
      title: 'Cell video',
      dirtyAt: NOW,
    });
    expect(stub.get('plcs/plc-1/assessments/grp-1')).not.toHaveProperty(
      'sourceQuizId'
    );
    expect(recompute).toHaveBeenCalledWith(expect.anything(), 'plc-1', 'grp-1');
  });

  it('recomputes now when the session ends', async () => {
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onVideoSession(
      sessionEvent(videoSession, { ...videoSession, status: 'ended' })
    );
    expect(recompute).toHaveBeenCalledWith(expect.anything(), 'plc-1', 'grp-1');
  });

  it('marks dirty when a video response gets a completedAt, not on a draft save', async () => {
    stub.store.set('video_activity_sessions/sess-a', videoSession);
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    const draft = { completedAt: null, score: null, answers: [] };
    await onVideoResponse(responseEvent(draft, { ...draft, answers: [{}] }));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();
    await onVideoResponse(
      responseEvent(draft, { ...draft, completedAt: NOW - 1 })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });

  it('marks dirty when a teacher grades a completed video response', async () => {
    stub.store.set('video_activity_sessions/sess-a', videoSession);
    stub.store.set('plcs/plc-1/assessments/grp-1', {
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    const done = { completedAt: 5, score: 50, answers: [], grading: {} };
    await onVideoResponse(
      responseEvent(done, { ...done, grading: { v3: { pointsAwarded: 1 } } })
    );
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW);
  });
});

describe('shared quiz target changes', () => {
  const onSynced = markPlcAssessmentDirtyOnSyncedQuiz as unknown as Handler;
  const content = (targets?: string[]): StubData => ({
    questions: [{ id: 'q1', targets: targets?.map((id) => ({ id })) }],
  });
  const event = (before: StubData | null, after: StubData | null) => ({
    params: { groupId: 'grp-1' },
    data: { before: snap(before), after: snap(after) },
  });
  const path = 'plcs/plc-1/assessments/grp-1';

  beforeEach(() => {
    stub.store.set('quiz_sessions/sess-1', linkedSession);
    stub.store.set(path, {
      id: 'grp-1',
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
  });

  it('marks the assessment dirty when a question target changes', async () => {
    await onSynced(event(content(), content(['t1'])));
    expect(stub.get(path)?.dirtyAt).toBe(NOW);
  });

  it('leaves the assessment alone when no target changed', async () => {
    await onSynced(event(content(['t1']), content(['t1'])));
    await onSynced(event(null, content(['t1'])));
    expect(stub.get(path)?.dirtyAt).toBeNull();
  });

  it('marks every group that ran the quiz and skips a bad group id', async () => {
    stub.store.set('quiz_sessions/sess-2', {
      ...linkedSession,
      plcId: 'plc-2',
    });
    stub.store.set('quiz_sessions/sess-3', {
      ...linkedSession,
      plcId: 'a/assessments/b',
    });
    stub.store.set('plcs/plc-2/assessments/grp-1', {
      id: 'grp-1',
      syncGroupId: 'grp-1',
      dirtyAt: null,
    });
    await onSynced(event(content(), content(['t1'])));
    expect(stub.get(path)?.dirtyAt).toBe(NOW);
    expect(stub.get('plcs/plc-2/assessments/grp-1')?.dirtyAt).toBe(NOW);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('marks the other groups when one group fails', async () => {
    stub.store.set('quiz_sessions/sess-0', {
      ...linkedSession,
      plcId: 'plc-0',
    });
    const collection = stub.db.collection.bind(stub.db);
    vi.spyOn(stub.db, 'collection').mockImplementation((name: string) => {
      const ref = collection(name);
      if (name !== 'plcs') return ref;
      const docRef = ref.doc.bind(ref);
      return {
        ...ref,
        doc: (id?: string) => {
          if (id === 'plc-0') throw new Error('boom');
          return docRef(id);
        },
      };
    });
    await onSynced(event(content(), content(['t1'])));
    expect(stub.get(path)?.dirtyAt).toBe(NOW);
    expect(logger.error).toHaveBeenCalled();
  });

  it('keeps a mark that is already pending', async () => {
    stub.store.set(path, { id: 'grp-1', syncGroupId: 'grp-1', dirtyAt: 5 });
    await onSynced(event(content(), content(['t1'])));
    expect(stub.get(path)?.dirtyAt).toBe(5);
  });
});
