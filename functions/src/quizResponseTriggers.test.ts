import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', async (importOriginal) => {
  const original = await importOriginal<typeof import('./firebaseAdmin')>();
  return {
    ...original,
    firestore: Object.assign(vi.fn(), original.firestore),
  };
});
vi.mock('firebase-functions/logger', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase-functions/logger')>()),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import * as admin from './firebaseAdmin';
import * as barrel from './index';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

interface ResponseTrigger {
  __endpoint: {
    eventTrigger?: {
      eventType: string;
      eventFilterPathPatterns?: { document?: string };
    };
  };
  run: (event: unknown) => Promise<void>;
}

const RESPONSE = 'quiz_sessions/qs1/responses/u1';
const ASSESSMENT = 'plcs/plc-1/assessments/grp-1';
const DRAFT: StubData = {
  studentUid: 'u1',
  status: 'in-progress',
  score: null,
  modificationLevel: 'none',
  answers: [{ questionId: 'q1', answer: 'A' }],
};

const responseTriggers = Object.entries(barrel)
  .filter(([, fn]) =>
    /^quiz_sessions\/\{\w+\}\/responses\/\{\w+\}$/.test(
      (fn as unknown as ResponseTrigger).__endpoint?.eventTrigger
        ?.eventFilterPathPatterns?.document ?? ''
    )
  )
  .map(([name, fn]) => ({ name, fn: fn as unknown as ResponseTrigger }));

const snap = (data: StubData | undefined) => ({
  exists: data !== undefined,
  data: () => data,
});

async function writeResponse(
  stub: ReturnType<typeof makeStubFirestore>,
  next: StubData
) {
  const invoked: string[] = [];
  let before = stub.get(RESPONSE);
  stub.store.set(RESPONSE, next);
  let after: StubData | undefined = next;
  let events = 0;
  while (JSON.stringify(before) !== JSON.stringify(after)) {
    events += 1;
    const type = !before ? 'created' : !after ? 'deleted' : 'updated';
    for (const { name, fn } of responseTriggers) {
      const listens = fn.__endpoint.eventTrigger?.eventType ?? '';
      if (!listens.includes('.written') && !listens.includes(`.${type}`))
        continue;
      invoked.push(name);
      const params = {
        sessionId: 'qs1',
        docId: 'u1',
        responseKey: 'u1',
        uid: 'u1',
      };
      await fn.run({
        params,
        time: new Date().toISOString(),
        data: { before: snap(before), after: snap(after) },
      });
    }
    before = after;
    after = stub.get(RESPONSE);
  }
  return { invoked, events };
}

describe('quiz response triggers', () => {
  let stub: ReturnType<typeof makeStubFirestore>;

  beforeEach(() => {
    stub = makeStubFirestore({
      [RESPONSE]: DRAFT,
      'admin_settings/gradebook_index': { enabled: true },
      'quiz_sessions/qs1': {
        teacherUid: 'tA',
        assignmentId: 'qs1',
        quizId: 'quiz-a',
        quizTitle: 'Unit 4 CFA',
        status: 'active',
        plcId: 'plc-1',
        syncGroupId: 'grp-1',
        publicQuestions: [],
      },
      'plcs/plc-1': {
        memberUids: ['tA'],
        members: { tA: { status: 'active' } },
      },
      [ASSESSMENT]: { syncGroupId: 'grp-1', dirtyAt: null },
    });
    vi.mocked(admin.firestore).mockReturnValue(stub.db as never);
  });

  it('runs two functions for a draft save, with no PLC work', async () => {
    const { invoked } = await writeResponse(stub, {
      ...DRAFT,
      answers: [{ questionId: 'q1', answer: 'B' }],
    });
    expect(invoked.sort()).toEqual([
      'gradeIndexQuizResponse',
      'plStaffQuizResponse',
    ]);
    expect(stub.reads).toEqual([]);
    expect(stub.writes).toEqual([]);
  });

  it('runs two functions per event for a submission and marks the PLC once', async () => {
    const { invoked, events } = await writeResponse(stub, {
      ...DRAFT,
      status: 'completed',
      submittedAt: Date.now(),
    });
    expect(events).toBe(2);
    expect(invoked).toHaveLength(4);
    expect(stub.writes.filter((w) => w.path === ASSESSMENT)).toHaveLength(1);
    expect(stub.get(ASSESSMENT)?.dirtyAt).toEqual(expect.any(Number));
  });

  it('releases a published answer key on the last attempt only', async () => {
    const submitWith = async (attemptLimit: number) => {
      stub.store.set('quiz_sessions/qs1', {
        ...stub.get('quiz_sessions/qs1'),
        attemptLimit,
        scoreVisibility: 'score-responses-and-answers',
      });
      stub.store.set('users/tA/quiz_assignments/qs1/key/published', {
        revealedAnswers: { q1: 'A' },
      });
      stub.store.set(RESPONSE, DRAFT);
      const { invoked } = await writeResponse(stub, {
        ...DRAFT,
        status: 'completed',
        completedAttempts: 1,
        submittedAt: Date.now(),
      });
      expect(new Set(invoked)).toEqual(
        new Set(['gradeIndexQuizResponse', 'plStaffQuizResponse'])
      );
      return stub.get(RESPONSE)?.revealedAnswers;
    };
    expect(await submitWith(2)).toBeUndefined();
    expect(await submitWith(1)).toEqual({ q1: 'A' });
  });
});
