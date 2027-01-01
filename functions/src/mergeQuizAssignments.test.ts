import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./firebaseAdmin', async () => {
  const { STUB_FIELD_DELETE } = await import('./testing/stubFirestore');
  const { FieldPath } = await import('firebase-admin/firestore');
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: Object.assign(vi.fn(), {
      FieldPath,
      FieldValue: {
        serverTimestamp: vi.fn(),
        delete: () => STUB_FIELD_DELETE,
      },
    }),
  };
});
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  applyMerge,
  MERGE_LOCK_MS,
  previewMerge,
  rewriteIds,
  type MergeCaller,
  type MergeDeps,
} from './mergeQuizAssignments';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const T = 1_700_000_000_000;
const teacher: MergeCaller = {
  uid: 't1',
  email: 't1@orono.k12.mn.us',
  anonymous: false,
  studentRole: false,
};
const KEY = [
  { id: 'q1', type: 'MC', points: 1, correctAnswer: 'A', options: ['A', 'B'] },
  { id: 'q2', type: 'MC', points: 1, correctAnswer: 'B', options: ['A', 'B'] },
];

const done = (uid: string, answers: string[], at: number): StubData => ({
  studentUid: uid,
  status: 'completed',
  classId: 'c1',
  answers: answers.map((a, i) => ({ questionId: `q${i + 1}`, answer: a })),
  submittedAt: at,
  completedAttempts: 1,
  turnIn: { at, claimed: at },
});

function seed(): Record<string, StubData> {
  const out: Record<string, StubData> = {};
  const add = (
    id: string,
    createdAt: number,
    extra: { session?: StubData; assignment?: StubData } = {}
  ) => {
    out[`users/t1/quiz_assignments/${id}`] = {
      quizId: 'quiz1',
      quizTitle: 'Fractions',
      status: 'inactive',
      createdAt,
      ...extra.assignment,
    };
    out[`users/t1/quiz_assignments/${id}/key/answers`] = { questions: KEY };
    out[`quiz_sessions/${id}`] = {
      teacherUid: 't1',
      assignmentId: id,
      quizId: 'quiz1',
      status: 'ended',
      code: `CODE${id}`,
      sessionMode: 'student',
      widgetKind: 'quiz',
      classIds: ['c1'],
      ...extra.session,
    };
    out[`quiz_join_codes/CODE${id}/sessions/${id}`] = { sessionId: id };
  };
  add('a1', T, {});
  add('a2', T + 10, {
    session: { classIds: ['c1', 'c2'], studentTargetClassIds: ['c1', 'c2'] },
    assignment: {
      targetMode: 'class',
      targetStudents: [{ sourcedId: 's2' }, { sourcedId: 's3' }],
    },
  });
  out['quiz_sessions/a1/responses/u1'] = done('u1', ['A', 'A'], T + 100);
  out['quiz_sessions/a1/responses/u2'] = done('u2', ['A', 'B'], T + 100);
  out['quiz_sessions/a1/responses/u4'] = {
    studentUid: 'u4',
    status: 'joined',
  };
  out['quiz_sessions/a2/responses/u2'] = done('u2', ['B', 'A'], T + 500);
  out['quiz_sessions/a2/responses/u3'] = {
    ...done('u3', ['A', 'B'], T + 600),
    answers: [
      {
        questionId: 'q1',
        answer: 'A',
        artifacts: [
          { id: 'x', storagePath: 'quiz_response_media/a2/u3/x.webm' },
        ],
      },
      { questionId: 'q2', answer: 'B' },
    ],
  };
  out['quiz_sessions/a2/responses/u3/attempts/1'] = { n: 1, sessionId: 'a2' };
  out['quiz_sessions/a2/attemptScores/u3'] = { sessionId: 'a2', attempts: [] };
  out['quiz_sessions/a2/grades/u3'] = {
    score: 50,
    attempt: 1,
    updatedAt: T + 700,
  };
  out['quiz_sessions/a1/grades/u2'] = { score: 100, attempt: 1, updatedAt: 1 };
  out['quiz_sessions/a2/seats/anon3'] = { responseKey: 'u3' };
  out['quiz_attempt_ledger/a2__u3'] = {
    completedAttempts: 1,
    lastSessionId: 'a2',
  };
  out['gradebook_marks/a2__u3'] = {
    ownerUid: 't1',
    sessionId: 'a2',
    studentUid: 'u3',
    comment: 'ok',
  };
  out['student_assignments/u3/items/a2'] = {
    teacherUid: 't1',
    sessionId: 'a2',
    kind: 'quiz',
  };
  out['student_assignments/u2/items/a2'] = {
    teacherUid: 't1',
    sessionId: 'a2',
    kind: 'quiz',
  };
  return out;
}

function setup(data = seed()) {
  const stub = makeStubFirestore(data);
  const copied: Array<[string, string]> = [];
  const removedMedia: string[] = [];
  const childNames = (path: string) =>
    [...stub.store.keys()]
      .filter((p) => p.startsWith(`${path}/`))
      .map((p) => p.slice(path.length + 1).split('/')[0]);
  const deps: MergeDeps = {
    db: stub.db as unknown as MergeDeps['db'],
    subcollections: (ref) =>
      Promise.resolve([...new Set(childNames(ref.path))]),
    deleteTree: (ref) => {
      for (const p of [...stub.store.keys()])
        if (p === ref.path || p.startsWith(`${ref.path}/`))
          stub.store.delete(p);
      return Promise.resolve();
    },
    copyPrefix: (from, to) => {
      copied.push([from, to]);
      return Promise.resolve();
    },
    deletePrefix: (prefix) => {
      removedMedia.push(prefix);
      return Promise.resolve();
    },
    pointerUids: () => [],
    now: () => T + 9999,
  };
  return { stub, deps, copied, removedMedia };
}

describe('rewriteIds', () => {
  it('moves media paths and session ids, and leaves other strings', () => {
    expect(
      rewriteIds(
        { a: 'quiz_response_media/s1/k/f.webm', b: ['s1', 's10'], c: 3 },
        's1',
        's2'
      )
    ).toEqual({ a: 'quiz_response_media/s2/k/f.webm', b: ['s2', 's10'], c: 3 });
  });
});

describe('previewMerge', () => {
  let env: ReturnType<typeof setup>;
  beforeEach(() => {
    env = setup();
  });

  it('keeps the assignment with the most students and lists students in both', async () => {
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.targetId).toBe('a1');
    expect(p.conflicts.map((c) => c.responseKey)).toEqual(['u2']);
    const [c] = p.conflicts;
    expect(c.results.a1.pct).toBe(100);
    expect(c.results.a2.pct).toBe(0);
    expect(c.suggested).toBe('a2');
  });

  it('keeps the one already in Schoology', async () => {
    const data = seed();
    data['lti_tool_columns/a2'] = { teacherUid: 't1' };
    const p = await previewMerge(setup(data).deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    expect(p.ok && p.targetId).toBe('a2');
  });

  it.each([
    [
      'different-quiz',
      (d: Record<string, StubData>) => {
        d['users/t1/quiz_assignments/a2'].quizId = 'other';
      },
    ],
    [
      'changed-questions',
      (d: Record<string, StubData>) => {
        d['users/t1/quiz_assignments/a2/key/answers'] = {
          questions: [{ ...KEY[0], correctAnswer: 'B' }, KEY[1]],
        };
      },
    ],
    [
      'still-open',
      (d: Record<string, StubData>) => {
        d['quiz_sessions/a2'].status = 'active';
        d['users/t1/quiz_assignments/a2'].status = 'active';
      },
    ],
    [
      'student-working',
      (d: Record<string, StubData>) => {
        d['quiz_sessions/a2/responses/u3'].status = 'in-progress';
      },
    ],
    [
      'paper',
      (d: Record<string, StubData>) => {
        d['users/t1/quiz_assignments/a2'].paper = true;
      },
    ],
    [
      'schoology-link',
      (d: Record<string, StubData>) => {
        d['quiz_sessions/a2'].ltiAttachment = { resourceLinkId: 'r' };
      },
    ],
    [
      'different-settings',
      (d: Record<string, StubData>) => {
        d['quiz_sessions/a2'].sessionMode = 'teacher';
      },
    ],
  ])('blocks %s', async (block, change) => {
    const data = seed();
    change(data);
    const p = await previewMerge(setup(data).deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    expect(p).toMatchObject({ ok: false, block });
  });

  it('allows a wording change', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2/key/answers'] = {
      questions: [{ ...KEY[0], text: 'Fixed a typo' }, KEY[1]],
    };
    const p = await previewMerge(setup(data).deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    expect(p.ok).toBe(true);
  });

  it("refuses another teacher's assignment", async () => {
    const p = await previewMerge(
      env.deps,
      { ...teacher, uid: 't2' },
      { assignmentIds: ['a1', 'a2'] }
    );
    expect(p).toMatchObject({ ok: false, block: 'not-found' });
  });

  it('refuses students', async () => {
    await expect(
      previewMerge(
        env.deps,
        { ...teacher, studentRole: true },
        {
          assignmentIds: ['a1', 'a2'],
        }
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('needs at least two distinct ids', async () => {
    await expect(
      previewMerge(env.deps, teacher, { assignmentIds: ['a1', 'a1'] })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('applyMerge', () => {
  it('needs a pick for every student in both', async () => {
    const { deps } = setup();
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: {},
      })
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('drops a stale grade doc instead of moving it as fresh', async () => {
    const data = seed();
    data['quiz_sessions/a2/grades/u3'] = {
      score: 50,
      attempt: 1,
      updatedAt: 1,
    };
    const { deps, stub } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a2' },
    });
    expect(stub.has('quiz_sessions/a1/responses/u3')).toBe(true);
    expect(stub.has('quiz_sessions/a1/grades/u3')).toBe(false);
  });

  it('refuses when the kept assignment changed since the preview', async () => {
    const { deps } = setup();
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a2',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('moves the picked results into the kept assignment and removes the other', async () => {
    const { deps, stub, copied } = setup();
    const out = await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a2' },
    });
    expect(out).toEqual({ targetId: 'a1', merged: 1 });
    const get = (p: string) => stub.get(p);

    expect(get('quiz_sessions/a1/responses/u2')?.submittedAt).toBe(T + 500);
    expect(get('quiz_sessions/a1/responses/u1')?.submittedAt).toBe(T + 100);
    const u3 = get('quiz_sessions/a1/responses/u3');
    expect(
      (u3?.answers as Array<{ artifacts?: Array<{ storagePath: string }> }>)[0]
        .artifacts?.[0].storagePath
    ).toBe('quiz_response_media/a1/u3/x.webm');
    expect(u3?.turnIn).toEqual({ at: T + 600, claimed: T + 600 });
    expect(copied).toContainEqual([
      'quiz_response_media/a2/u3/',
      'quiz_response_media/a1/u3/',
    ]);
    expect(get('quiz_sessions/a1/responses/u3/attempts/1')).toEqual({
      n: 1,
      sessionId: 'a1',
    });
    expect(get('quiz_sessions/a1/attemptScores/u3')?.sessionId).toBe('a1');
    expect(get('quiz_sessions/a1/grades/u3')).toEqual({
      score: 50,
      attempt: 1,
      updatedAt: T + 9999,
    });
    expect(stub.has('quiz_sessions/a1/grades/u2')).toBe(false);
    expect(get('quiz_sessions/a1/seats/anon3')).toEqual({ responseKey: 'u3' });
    expect(get('quiz_attempt_ledger/a1__u3')?.lastSessionId).toBe('a1');
    expect(get('gradebook_marks/a1__u3')).toMatchObject({
      sessionId: 'a1',
      comment: 'ok',
    });
    expect(get('student_assignments/u3/items/a1')?.sessionId).toBe('a1');
    expect(get('student_assignments/u2/items/a1')?.sessionId).toBe('a1');

    expect(get('quiz_sessions/a1')).toMatchObject({
      classIds: ['c1', 'c2'],
      studentTargetClassIds: ['c2'],
    });
    expect(get('users/t1/quiz_assignments/a1')).toMatchObject({
      targetStudents: [{ sourcedId: 's2' }, { sourcedId: 's3' }],
      mergedFrom: [{ id: 'a2', createdAt: T + 10, mergedAt: T + 9999 }],
    });

    for (const p of [
      'quiz_sessions/a2',
      'quiz_sessions/a2/responses/u3',
      'users/t1/quiz_assignments/a2',
      'quiz_join_codes/CODEa2/sessions/a2',
      'quiz_attempt_ledger/a2__u3',
      'gradebook_marks/a2__u3',
    ])
      expect(stub.has(p)).toBe(false);
    expect(stub.has('quiz_join_codes/CODEa1/sessions/a1')).toBe(true);
  });

  it('keeps own times, each from the assignment whose result is kept', async () => {
    const data = seed();
    const put = (id: string, own: Record<string, StubData>) => {
      data[`quiz_sessions/${id}`].studentOwnTimes = own;
      data[`quiz_sessions/${id}`].ownTimesTaken = own;
      data[`users/t1/quiz_assignments/${id}`].ownTimesByStudentUid = own;
    };
    put('a1', { u2: { openAt: T }, u3: { openAt: T } });
    put('a2', { u2: { openAt: T + 1 }, u3: { openAt: T + 1 } });
    const { deps, stub } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    const kept = { u2: { openAt: T }, u3: { openAt: T + 1 } };
    expect(stub.get('quiz_sessions/a1')?.studentOwnTimes).toEqual(kept);
    expect(stub.get('quiz_sessions/a1')?.ownTimesTaken).toEqual(kept);
    expect(
      stub.get('users/t1/quiz_assignments/a1')?.ownTimesByStudentUid
    ).toEqual(kept);
  });

  it('brings over the time a student already had with the result it keeps', async () => {
    const data = seed();
    data['quiz_sessions/a1'].studentWorked = {
      u2: [{ from: T, to: T + 5 }],
      u3: [{ from: T, to: T + 5 }],
    };
    Object.assign(data['quiz_sessions/a2'], {
      studentWorked: {
        u2: [{ from: T + 20, to: T + 25 }],
        u3: [{ from: T + 20, to: T + 25 }],
      },
      studentLetIn: { u3: { at: T + 30, until: T + 40 } },
      studentAccess: { u3: T + 40 },
    });
    const { deps, stub } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    const u3 = [
      { from: T + 20, to: T + 25 },
      { from: T + 30, to: T + 40 },
    ];
    const session = stub.get('quiz_sessions/a1');
    expect(session?.studentWorked).toEqual({
      u2: [{ from: T, to: T + 5 }],
      u3,
    });
    expect(session?.studentLetIn).toEqual({
      u3: { at: T + 30, until: T + 40 },
    });
    expect(stub.get('quiz_sessions/a1/student_times/u3')).toMatchObject({
      studentWorked: { u3 },
      studentLetIn: { u3: { at: T + 30, until: T + 40 } },
    });
  });

  it('puts no times on a session that hides them', async () => {
    const data = seed();
    data['quiz_sessions/a1'].studentTimesHidden = true;
    Object.assign(data['quiz_sessions/a2'], {
      studentWorked: { u3: [{ from: T, to: T + 5 }] },
      studentOwnTimes: { u3: { openAt: T } },
    });
    const { deps, stub } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    for (const field of ['studentWorked', 'studentOwnTimes'])
      expect(stub.get('quiz_sessions/a1')).not.toHaveProperty(field);
    expect(stub.get('quiz_sessions/a1/student_times/u3')).toMatchObject({
      studentWorked: { u3: [{ from: T, to: T + 5 }] },
      studentOwnTimes: { u3: { openAt: T } },
    });
  });

  it('keeps the target result and its pointer when the teacher picks it', async () => {
    const data = seed();
    data['student_assignments/u2/items/a1'] = {
      teacherUid: 't1',
      sessionId: 'a1',
      kind: 'quiz',
      mine: true,
    };
    const { deps, stub } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(stub.get('quiz_sessions/a1/responses/u2')?.submittedAt).toBe(
      T + 100
    );
    expect(stub.get('student_assignments/u2/items/a1')?.mine).toBe(true);
    expect(stub.get('quiz_sessions/a1/grades/u2')?.score).toBe(100);
  });

  it('refuses when more than one has a Schoology column', async () => {
    const data = seed();
    data['lti_tool_columns/a2'] = { teacherUid: 't1' };
    data['lti_tool_columns/a1'] = { teacherUid: 't1' };
    const { deps } = setup(data);
    const out = await previewMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    expect(out).toMatchObject({ ok: false, block: 'schoology-many' });
  });

  it('refuses while a student has a pass or a make-up hold', async () => {
    for (const extra of [
      { passHold: { until: T + 99_999 } },
      { reopenedFor: ['u3'] },
      { studentAccess: { u3: T + 99_999 } },
    ]) {
      const data = seed();
      data['quiz_sessions/a2'] = { ...data['quiz_sessions/a2'], ...extra };
      const { deps } = setup(data);
      expect(
        await previewMerge(deps, teacher, { assignmentIds: ['a1', 'a2'] })
      ).toMatchObject({
        ok: false,
        block: 'student-pass',
        assignmentId: 'a2',
      });
    }
  });

  it('allows a pass that has run out', async () => {
    const data = seed();
    data['quiz_sessions/a2'] = {
      ...data['quiz_sessions/a2'],
      studentAccess: { u3: T },
    };
    const { deps } = setup(data);
    expect(
      await previewMerge(deps, teacher, { assignmentIds: ['a1', 'a2'] })
    ).toMatchObject({ ok: true });
  });

  it('refuses a granted retake that has not been submitted', async () => {
    const data = seed();
    data['quiz_sessions/a2/responses/u5'] = {
      studentUid: 'u5',
      status: 'joined',
      completedAttempts: 1,
    };
    const { deps } = setup(data);
    expect(
      await previewMerge(deps, teacher, { assignmentIds: ['a1', 'a2'] })
    ).toMatchObject({
      ok: false,
      block: 'student-working',
    });
  });

  it('refuses when translated blank answers differ', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'] = {
      ...data['users/t1/quiz_assignments/a2'],
      localizedFibAnswers: { es: { q1: ['uno'] } },
    };
    const { deps } = setup(data);
    expect(
      await previewMerge(deps, teacher, { assignmentIds: ['a1', 'a2'] })
    ).toMatchObject({
      ok: false,
      block: 'changed-questions',
    });
  });

  it('keeps source classes closed, due dates, skips and every pointer', async () => {
    const data = seed();
    data['quiz_sessions/a1'] = {
      ...data['quiz_sessions/a1'],
      periodAccess: { c1: { state: 'closed', closedAt: T } },
    };
    data['quiz_sessions/a2'] = {
      ...data['quiz_sessions/a2'],
      dueAt: T + 50,
      periodAccess: { c2: { state: 'open' } },
    };
    data['users/t1/quiz_assignments/a2'] = {
      ...data['users/t1/quiz_assignments/a2'],
      excludedTargets: [{ sourcedId: 's9' }],
    };
    data['student_assignments/u9/items/a2'] = {
      teacherUid: 't1',
      sessionId: 'a2',
      kind: 'quiz',
    };
    const { stub, deps } = setup(data);
    deps.pointerUids = (a) => (a.excludedTargets ? ['u9'] : []);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    const session = stub.get('quiz_sessions/a1') as Record<string, unknown>;
    expect(session.periodAccess).toMatchObject({
      c1: { state: 'closed' },
      c2: { state: 'closed', closedAt: T + 9999 },
    });
    expect(session.dueAtByClassId).toMatchObject({ c2: T + 50 });
    expect(
      (stub.get('users/t1/quiz_assignments/a1') as Record<string, unknown>)
        .excludedTargets
    ).toEqual([{ sourcedId: 's9' }]);
    expect(stub.get('student_assignments/u9/items/a1')).toMatchObject({
      sessionId: 'a1',
      dueAt: T + 50,
    });
    expect(stub.get('student_assignments/u3/items/a1')).toMatchObject({
      dueAt: T + 50,
    });
  });

  it("moves removed students' archived answers with their seat", async () => {
    const data = seed();
    data['quiz_sessions/a2/archived_responses/old1'] = {
      originalResponseKey: 'u3',
      sessionId: 'a2',
    };
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(stub.get('quiz_sessions/a1/archived_responses/old1')).toEqual({
      originalResponseKey: 'u3',
      sessionId: 'a1',
    });
  });

  it('refuses a second merge while one is running', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'].mergeLock = T + 60_000;
    const { stub, deps } = setup(data);
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(stub.has('quiz_sessions/a2')).toBe(true);
    expect(stub.get('users/t1/quiz_assignments/a2')?.mergeLock).toBe(
      T + 60_000
    );
    expect(stub.get('users/t1/quiz_assignments/a1')).not.toHaveProperty(
      'mergeLock'
    );
  });

  it('takes over a lock that has run out', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'].mergeLock = T;
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(stub.has('quiz_sessions/a2')).toBe(false);
  });

  it('frees the lock after a merge, so the next merge runs', async () => {
    const data = seed();
    for (const [p, v] of Object.entries(seed()))
      if (p.includes('/a2')) data[p.replace(/a2/g, 'a3')] = v;
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(stub.get('users/t1/quiz_assignments/a1')).not.toHaveProperty(
      'mergeLock'
    );
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a3'],
      targetId: 'a1',
      keep: { u2: 'a1', u3: 'a1' },
    });
    expect(stub.has('quiz_sessions/a3')).toBe(false);
    expect(stub.get('users/t1/quiz_assignments/a1')).not.toHaveProperty(
      'mergeLock'
    );
  });

  it('frees the lock when a merge stops', async () => {
    const { stub, deps } = setup();
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: {},
      })
    ).rejects.toMatchObject({ code: 'aborted' });
    for (const id of ['a1', 'a2'])
      expect(stub.get(`users/t1/quiz_assignments/${id}`)).not.toHaveProperty(
        'mergeLock'
      );
  });

  const pinRow = (uid: string, cls: string, pin: string, at: number) => ({
    ...done(uid, ['A', 'B'], at),
    classId: cls,
    pin,
  });

  it('matches a PIN student across class names in the same class and keeps one row', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = {
      ...pinRow('anon7', 'c1', '42', T + 100),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a1/seats/anon7'] = { responseKey: 'pin-p1-42' };
    data['quiz_attempt_ledger/a1__anon7'] = { completedAttempts: 1 };
    data['gradebook_marks/a1__anon7'] = { sessionId: 'a1' };
    data['users/t1/quiz_assignments/a1/live_log/e1'] = {
      responseKey: 'pin-p1-42',
    };
    data['quiz_sessions/a2/responses/pin-period_1-42'] = {
      ...pinRow('anon8', 'c1', '42', T + 700),
      classPeriod: 'Period 1',
    };
    data['quiz_sessions/a2/seats/anon8'] = { responseKey: 'pin-period_1-42' };
    data['quiz_sessions/a2/attemptScores/pin-period_1-42'] = { attempts: [] };
    data['quiz_sessions/a1/grades/pin-p1-42'] = { score: 10, attempt: 1 };
    data['quiz_sessions/a2/grades/pin-period_1-42'] = {
      score: 90,
      attempt: 1,
      updatedAt: T + 800,
    };
    data['quiz_attempt_ledger/a2__anon8'] = {
      completedAttempts: 1,
      lastSessionId: 'a2',
    };
    const env = setup(data);
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    if (!p.ok) throw new Error('blocked');
    const row = p.conflicts.find((c) => c.responseKey === 'pin-p1-42');
    expect(Object.keys(row?.results ?? {}).sort()).toEqual(['a1', 'a2']);
    expect(row?.suggested).toBe('a2');

    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', 'pin-p1-42': 'a2' },
    });
    for (const path of [
      'quiz_sessions/a1/seats/anon7',
      'users/t1/quiz_assignments/a1/live_log/e1',
      'quiz_attempt_ledger/a1__anon7',
      'gradebook_marks/a1__anon7',
    ])
      expect(env.stub.has(path)).toBe(false);
    expect(env.removedMedia).toEqual(['quiz_response_media/a1/pin-p1-42/']);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-42')).toBe(
      false
    );
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-42')).toMatchObject({
      studentUid: 'anon8',
      submittedAt: T + 700,
      classPeriod: 'P1',
    });
    expect(env.stub.get('quiz_sessions/a1/seats/anon8')).toEqual({
      responseKey: 'pin-p1-42',
    });
    expect(env.stub.has('quiz_sessions/a1/attemptScores/pin-p1-42')).toBe(true);
    expect(env.stub.get('quiz_sessions/a1/grades/pin-p1-42')).toEqual({
      score: 90,
      attempt: 1,
      updatedAt: T + 9999,
    });
    expect(env.stub.has('quiz_sessions/a1/grades/pin-period_1-42')).toBe(false);
    expect(env.stub.has('quiz_attempt_ledger/a1__anon8')).toBe(true);
  });

  it('keeps one PIN in two classes on one device as two students', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-05'] = pinRow(
      'ipad',
      'c1',
      '05',
      T + 100
    );
    data['quiz_sessions/a2/responses/pin-p2-05'] = pinRow(
      'ipad',
      'c2',
      '05',
      T + 700
    );
    const env = setup(data);
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    if (!p.ok) throw new Error('blocked');
    expect(p.conflicts.map((c) => c.responseKey)).toEqual(['u2']);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-05')).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p2-05')).toBe(true);
  });

  it('keeps the ledger and mark of a dropped row when a kept row shares its sign-in', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = pinRow(
      'ipad',
      'c1',
      '42',
      T + 100
    );
    data['quiz_sessions/a1/responses/pin-p1-43'] = pinRow(
      'ipad',
      'c1',
      '43',
      T + 150
    );
    data['quiz_sessions/a2/responses/pin-period_1-42'] = pinRow(
      'anon8',
      'c1',
      '42',
      T + 700
    );
    data['quiz_attempt_ledger/a1__ipad'] = { completedAttempts: 1 };
    data['gradebook_marks/a1__ipad'] = { sessionId: 'a1' };
    data['quiz_sessions/a1'].periodNames = ['P1'];
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', 'pin-p1-42': 'a2' },
    });
    expect(
      env.stub.get('quiz_sessions/a1/responses/pin-p1-42')?.studentUid
    ).toBe('anon8');
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-43')).toBe(true);
    expect(env.stub.has('quiz_attempt_ledger/a1__ipad')).toBe(true);
    expect(env.stub.has('gradebook_marks/a1__ipad')).toBe(true);
  });

  it("never replaces another PIN student's ledger, mark or seat on the same device", async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-43'] = {
      ...pinRow('ipad', 'c1', '43', T + 150),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a1/seats/ipad'] = { responseKey: 'pin-p1-43' };
    data['quiz_attempt_ledger/a1__ipad'] = { completedAttempts: 1, by: '43' };
    data['gradebook_marks/a1__ipad'] = { sessionId: 'a1', comment: '43' };
    data['quiz_sessions/a2/responses/pin-p1-42'] = {
      ...pinRow('ipad', 'c1', '42', T + 700),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a2/seats/ipad'] = { responseKey: 'pin-p1-42' };
    data['quiz_attempt_ledger/a2__ipad'] = { completedAttempts: 1, by: '42' };
    data['gradebook_marks/a2__ipad'] = {
      ownerUid: 't1',
      sessionId: 'a2',
      comment: '42',
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-43')).toBe(true);
    expect(env.stub.get('quiz_sessions/a1/seats/ipad')).toEqual({
      responseKey: 'pin-p1-43',
    });
    expect(env.stub.get('quiz_attempt_ledger/a1__ipad')?.by).toBe('43');
    expect(env.stub.get('gradebook_marks/a1__ipad')?.comment).toBe('43');
    expect(env.stub.has('quiz_attempt_ledger/a2__ipad')).toBe(false);
    expect(env.stub.has('gradebook_marks/a2__ipad')).toBe(false);
  });

  it("replaces a dropped row's sign-in docs with the first moved row on that device", async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = {
      ...pinRow('ipad', 'c1', '42', T + 100),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a1'].periodNames = ['P1'];
    data['quiz_attempt_ledger/a1__ipad'] = { completedAttempts: 5 };
    data['gradebook_marks/a1__ipad'] = { sessionId: 'a1', comment: 'old' };
    for (const pin of ['42', '43'])
      data[`quiz_sessions/a2/responses/pin-period_1-${pin}`] = {
        ...pinRow('ipad', 'c1', pin, T + 700),
        classPeriod: 'Period 1',
      };
    data['quiz_attempt_ledger/a2__ipad'] = { completedAttempts: 1 };
    data['gradebook_marks/a2__ipad'] = {
      ownerUid: 't1',
      sessionId: 'a2',
      comment: 'new',
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', 'pin-p1-42': 'a2' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-43')).toBe(
      false
    );
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-43')).toMatchObject({
      classPeriod: 'P1',
    });
    expect(env.stub.get('quiz_attempt_ledger/a1__ipad')).toMatchObject({
      completedAttempts: 1,
      lastSessionId: 'a1',
    });
    expect(env.stub.get('gradebook_marks/a1__ipad')?.comment).toBe('new');
  });

  it('creates the shared sign-in docs once when only moved rows share a device', async () => {
    const data = seed();
    data['quiz_sessions/a2/responses/pin-p1-42'] = {
      ...pinRow('ipad', 'c1', '42', T + 700),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a2/responses/pin-p1-43'] = {
      ...pinRow('ipad', 'c1', '43', T + 800),
      classPeriod: 'P1',
    };
    data['quiz_sessions/a1/responses/u5'] = {
      studentUid: 'u5',
      status: 'joined',
    };
    data['quiz_attempt_ledger/a2__ipad'] = { completedAttempts: 2 };
    data['gradebook_marks/a2__ipad'] = { sessionId: 'a2', comment: 'both' };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.get('quiz_attempt_ledger/a1__ipad')).toMatchObject({
      completedAttempts: 2,
      lastSessionId: 'a1',
    });
    expect(env.stub.get('gradebook_marks/a1__ipad')?.comment).toBe('both');
  });

  it('lets a retry run once a stopped merge reaches the function limit', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'].mergeLock =
      T + 9999 - 540_000 + MERGE_LOCK_MS;
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(stub.has('quiz_sessions/a2')).toBe(false);
  });

  it('takes no lock on a source an earlier merge already marked', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'].mergedInto = 'a1';
    const { stub, deps } = setup(data);
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(stub.get('users/t1/quiz_assignments/a1')).not.toHaveProperty(
      'mergeLock'
    );
    expect(stub.has('users/t1/quiz_assignments/a2')).toBe(false);
    expect(stub.has('quiz_sessions/a2')).toBe(false);
  });

  it("never deletes another teacher's mark, column or PLC entry in a sweep", async () => {
    const data = seed();
    for (const id of ['x8', 'x9'])
      data[`users/t1/quiz_assignments/${id}`] = {
        mergedInto: 'a1',
        plc: { id: 'plcV' },
      };
    data['quiz_sessions/x9'] = { teacherUid: 't2', code: 'CODEx9' };
    data['quiz_join_codes/CODEx9/sessions/x9'] = { sessionId: 'x9' };
    const victim: string[] = [];
    for (const id of ['x8', 'x9']) {
      const owned = { ownerUid: 't2', sessionId: id };
      data[`gradebook_marks/${id}__s1`] = owned;
      data[`gradebook_columns/${id}`] = owned;
      data[`plcs/plcV/assignment_index/${id}`] = owned;
      victim.push(
        `gradebook_marks/${id}__s1`,
        `gradebook_columns/${id}`,
        `plcs/plcV/assignment_index/${id}`
      );
    }
    victim.push('quiz_sessions/x9', 'quiz_join_codes/CODEx9/sessions/x9');
    const { stub, deps } = setup(data);
    await expect(
      previewMerge(deps, teacher, { assignmentIds: ['a1', 'x9'] })
    ).resolves.toMatchObject({ ok: false, block: 'not-found' });
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'x8'],
        targetId: 'a1',
        keep: {},
      })
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    for (const path of victim) expect(stub.has(path)).toBe(true);
    expect(stub.has('users/t1/quiz_assignments/x8')).toBe(false);
    expect(stub.has('users/t1/quiz_assignments/x9')).toBe(false);
  });

  it("never deletes another teacher's data named in the kept assignment's merge history", async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a1'].mergedFrom = [
      { id: 'x9' },
      { id: '../x' },
    ];
    data['users/t1/quiz_assignments/x9'] = {
      mergedInto: 'a1',
      plc: { id: 'plcV' },
    };
    data['quiz_sessions/x9'] = { teacherUid: 't2' };
    const owned = { ownerUid: 't2', sessionId: 'x9' };
    data['gradebook_marks/x9__s1'] = owned;
    data['gradebook_columns/x9'] = owned;
    data['plcs/plcV/assignment_index/x9'] = owned;
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    for (const path of [
      'quiz_sessions/x9',
      'gradebook_marks/x9__s1',
      'gradebook_columns/x9',
      'plcs/plcV/assignment_index/x9',
    ])
      expect(stub.has(path)).toBe(true);
  });

  it('stops before removing a source when another run took over the lock', async () => {
    const env = setup();
    const copy = env.deps.copyPrefix;
    env.deps.copyPrefix = async (from, to) => {
      await env.stub.db
        .doc('users/t1/quiz_assignments/a2')
        .update({ mergeLock: { until: T + 99_999_999, token: 'retry' } });
      return copy(from, to);
    };
    await expect(
      applyMerge(env.deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(env.stub.has('quiz_sessions/a2')).toBe(true);
    expect(env.stub.get('users/t1/quiz_assignments/a2')?.mergeLock).toEqual({
      until: T + 99_999_999,
      token: 'retry',
    });
    expect(env.stub.get('users/t1/quiz_assignments/a1')).not.toHaveProperty(
      'mergeLock'
    );
  });

  it('says merging now, without sweeping, while a merge holds a marked source', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a1'].mergeLock = {
      until: T + 60_000,
      token: 'run1',
    };
    data['users/t1/quiz_assignments/a2'].mergedInto = 'a1';
    const { stub, deps } = setup(data);
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'aborted' });
    expect(stub.has('users/t1/quiz_assignments/a2')).toBe(true);
    expect(stub.has('quiz_sessions/a2')).toBe(true);
  });

  it('asks the teacher to pick when two classes share a response key', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-block_a-05'] = pinRow(
      'd1',
      'c1',
      '05',
      T + 100
    );
    data['quiz_sessions/a2/responses/pin-block_a-05'] = pinRow(
      'd2',
      'c2',
      '05',
      T + 700
    );
    const env = setup(data);
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    if (!p.ok) throw new Error('blocked');
    expect(p.conflicts.map((c) => c.responseKey)).toContain('pin-block_a-05');
    await expect(
      applyMerge(env.deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ code: 'aborted' });
  });

  it('never joins two rows of one assignment', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = pinRow(
      'anon7',
      'c1',
      '42',
      T + 100
    );
    data['quiz_sessions/a1/responses/pin-first-42'] = pinRow(
      'anon9',
      'c1',
      '42',
      T + 200
    );
    data['quiz_sessions/a2/responses/pin-period_1-42'] = pinRow(
      'anon8',
      'c1',
      '42',
      T + 700
    );
    data['quiz_sessions/a1'].periodNames = ['P1', 'First'];
    const env = setup(data);
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    if (!p.ok) throw new Error('blocked');
    const pins = p.conflicts.filter((c) => c.responseKey.startsWith('pin-'));
    expect(pins).toHaveLength(1);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', [pins[0].responseKey]: 'a2' },
    });
    const kept = ['pin-p1-42', 'pin-first-42', 'pin-period_1-42'].filter((k) =>
      env.stub.has(`quiz_sessions/a1/responses/${k}`)
    );
    expect(kept).toHaveLength(2);
    expect(kept).not.toContain('pin-period_1-42');
    expect(
      kept.map(
        (k) => env.stub.get(`quiz_sessions/a1/responses/${k}`)?.studentUid
      )
    ).toContain('anon8');
  });

  it('finishes removing a source whose session outlived an earlier stopped merge', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a1'].mergedFrom = [
      { id: 'old', createdAt: T, mergedAt: T },
    ];
    data['quiz_sessions/old'] = { teacherUid: 't1', code: 'CODEold' };
    data['quiz_sessions/old/responses/u1'] = done('u1', ['A', 'A'], T);
    data['quiz_join_codes/CODEold/sessions/old'] = { sessionId: 'old' };
    const { stub, deps } = setup(data);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    for (const path of [
      'quiz_sessions/old',
      'quiz_sessions/old/responses/u1',
      'quiz_join_codes/CODEold/sessions/old',
    ])
      expect(stub.has(path)).toBe(false);
  });

  it('marks a source as merged before deleting its ledgers or marks', async () => {
    const { stub, deps } = setup();
    const markedAt: Record<string, boolean> = {};
    const remove = stub.store.delete.bind(stub.store);
    stub.store.delete = (path: string) => {
      if (
        path === 'quiz_attempt_ledger/a2__u3' ||
        path === 'gradebook_marks/a2__u3'
      )
        markedAt[path] =
          stub.get('users/t1/quiz_assignments/a2')?.mergedInto === 'a1';
      return remove(path);
    };
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(markedAt).toEqual({
      'quiz_attempt_ledger/a2__u3': true,
      'gradebook_marks/a2__u3': true,
    });
  });

  it('removes a source session before its assignment', async () => {
    const { stub, deps } = setup();
    const order: string[] = [];
    const deleteTree = deps.deleteTree;
    deps.deleteTree = (ref) => {
      order.push(ref.path);
      return deleteTree(ref);
    };
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(order.indexOf('quiz_sessions/a2')).toBeGreaterThan(-1);
    expect(order.indexOf('quiz_sessions/a2')).toBeLessThan(
      order.indexOf('users/t1/quiz_assignments/a2')
    );
    expect(stub.has('users/t1/quiz_assignments/a2')).toBe(false);
  });

  const withA3 = () => {
    const data = seed();
    for (const [p, v] of Object.entries(seed()))
      if (p.includes('/a2')) data[p.replace(/a2/g, 'a3')] = { ...v };
    data['quiz_sessions/a3'].code = 'CODEa3';
    return data;
  };

  it('finishes a source left marked when a merge stopped, from the preview', async () => {
    const data = withA3();
    data['users/t1/quiz_assignments/a2'].mergedInto = 'a1';
    data['users/t1/quiz_assignments/a2'].plc = { id: 'plc1' };
    data['plcs/plc1/assignment_index/a2'] = { sessionId: 'a2', ownerUid: 't1' };
    data['gradebook_columns/a2'] = { sessionId: 'a2', ownerUid: 't1' };
    const { stub, deps } = setup(data);
    await expect(
      previewMerge(deps, teacher, { assignmentIds: ['a1', 'a2', 'a3'] })
    ).resolves.toMatchObject({ ok: false, block: 'not-found' });
    for (const path of [
      'users/t1/quiz_assignments/a2',
      'quiz_sessions/a2',
      'quiz_sessions/a2/responses/u3',
      'quiz_join_codes/CODEa2/sessions/a2',
      'plcs/plc1/assignment_index/a2',
      'gradebook_columns/a2',
      'gradebook_marks/a2__u3',
      'quiz_attempt_ledger/a2__u3',
    ])
      expect(stub.has(path)).toBe(false);

    const p = await previewMerge(deps, teacher, {
      assignmentIds: ['a1', 'a3'],
    });
    if (!p.ok) throw new Error(p.block);
    await applyMerge(deps, teacher, {
      assignmentIds: ['a1', 'a3'],
      targetId: p.targetId,
      keep: { u2: 'a1' },
    });
    expect(stub.has('quiz_sessions/a3')).toBe(false);
    expect(stub.has('quiz_sessions/a1/responses/u3')).toBe(true);
  });

  it('leaves a marked source alone in a view-as preview', async () => {
    const data = seed();
    data['users/t1/quiz_assignments/a2'].mergedInto = 'a1';
    const { stub, deps } = setup(data);
    await expect(
      previewMerge(
        deps,
        teacher,
        { assignmentIds: ['a1', 'a2'] },
        { sweep: false }
      )
    ).resolves.toMatchObject({ ok: false, block: 'not-found' });
    expect(stub.has('users/t1/quiz_assignments/a2')).toBe(true);
    expect(stub.has('quiz_sessions/a2')).toBe(true);
  });

  it('moves the recordings of a PIN row that takes the kept key', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = {
      ...pinRow('anon7', 'c1', '42', T + 100),
      classPeriod: 'P1',
    };
    const path = 'quiz_response_media/a2/pin-period_1-42/x.webm';
    data['quiz_sessions/a2/responses/pin-period_1-42'] = {
      ...pinRow('anon8', 'c1', '42', T + 700),
      classPeriod: 'Period 1',
      answers: [
        { questionId: 'q1', answer: 'A', artifacts: [{ storagePath: path }] },
      ],
      artifactArchive: { x: { sourcePath: path } },
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', 'pin-p1-42': 'a2' },
    });
    const moved = 'quiz_response_media/a1/pin-p1-42/x.webm';
    expect(env.copied).toContainEqual([
      'quiz_response_media/a2/pin-period_1-42/',
      'quiz_response_media/a1/pin-p1-42/',
    ]);
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-42')).toMatchObject({
      answers: [{ artifacts: [{ storagePath: moved }] }],
      artifactArchive: { x: { sourcePath: moved } },
    });
  });

  it('keeps the source key when no class name fits the kept key', async () => {
    const data = seed();
    data['quiz_sessions/a1/responses/pin-p1-42'] = pinRow(
      'anon7',
      'c1',
      '42',
      T + 100
    );
    data['quiz_sessions/a2/responses/pin-period_1-42'] = pinRow(
      'anon8',
      'c1',
      '42',
      T + 700
    );
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1', 'pin-p1-42': 'a2' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(false);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-42')).toBe(
      true
    );
  });

  const renamedClass = () => {
    const data = seed();
    Object.assign(data['quiz_sessions/a1'], {
      periodNames: ['P1'],
      classPeriodByClassId: { c1: 'P1' },
    });
    data['users/t1/quiz_assignments/a1'].periodNames = ['P1'];
    Object.assign(data['quiz_sessions/a2'], {
      periodNames: ['Period 1', 'P2'],
      classPeriodByClassId: { c1: 'Period 1', c2: 'P2' },
    });
    data['users/t1/quiz_assignments/a2'].periodNames = ['Period 1', 'P2'];
    data['quiz_sessions/a1/responses/pin-p1-43'] = {
      ...pinRow('anon3', 'c1', '43', T + 100),
      classPeriod: 'P1',
    };
    const path = 'quiz_response_media/a2/pin-period_1-42/x.webm';
    data['quiz_sessions/a2/responses/pin-period_1-42'] = {
      ...pinRow('anon8', 'c1', '42', T + 700),
      classPeriod: 'Period 1',
      answers: [
        { questionId: 'q1', answer: 'A', artifacts: [{ storagePath: path }] },
      ],
      artifactArchive: { x: { sourcePath: path } },
    };
    data['quiz_sessions/a2/responses/pin-period_1-42/attempts/1'] = {
      sessionId: 'a2',
    };
    data['quiz_sessions/a2/seats/anon8'] = { responseKey: 'pin-period_1-42' };
    data['quiz_sessions/a2/attemptScores/pin-period_1-42'] = { attempts: [] };
    data['quiz_sessions/a2/archived_responses/old1'] = {
      originalResponseKey: 'pin-period_1-42',
    };
    data['users/t1/quiz_assignments/a2/live_log/e9'] = {
      responseKey: 'pin-period_1-42',
    };
    return data;
  };

  it("gives a source-only PIN student the kept assignment's class name", async () => {
    const env = setup(renamedClass());
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    const moved = 'quiz_response_media/a1/pin-p1-42/x.webm';
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-42')).toBe(
      false
    );
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-42')).toMatchObject({
      studentUid: 'anon8',
      classPeriod: 'P1',
      answers: [{ artifacts: [{ storagePath: moved }] }],
      artifactArchive: { x: { sourcePath: moved } },
    });
    expect(env.copied).toContainEqual([
      'quiz_response_media/a2/pin-period_1-42/',
      'quiz_response_media/a1/pin-p1-42/',
    ]);
    expect(
      env.stub.has('quiz_sessions/a1/responses/pin-p1-42/attempts/1')
    ).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/attemptScores/pin-p1-42')).toBe(true);
    expect(env.stub.get('quiz_sessions/a1/seats/anon8')).toEqual({
      responseKey: 'pin-p1-42',
    });
    expect(
      env.stub.get('quiz_sessions/a1/archived_responses/old1')
    ).toMatchObject({ originalResponseKey: 'pin-p1-42' });
    expect(
      env.stub.get('users/t1/quiz_assignments/a1/live_log/e9')
    ).toMatchObject({ responseKey: 'pin-p1-42' });
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-43')).toMatchObject({
      studentUid: 'anon3',
    });
    for (const path of ['quiz_sessions/a1', 'users/t1/quiz_assignments/a1']) {
      const doc = env.stub.get(path);
      expect([...(doc?.periodNames as string[])].sort()).toEqual(['P1', 'P2']);
      expect(doc?.classPeriodByClassId).toEqual({ c1: 'P1', c2: 'P2' });
    }
  });

  it('keeps a superseded class name that another class still uses', async () => {
    const data = renamedClass();
    data['quiz_sessions/a2'].classPeriodByClassId = {
      c1: 'Period 1',
      c2: 'Period 1',
    };
    data['quiz_sessions/a2/responses/pin-period_1-50'] = {
      ...pinRow('anon9', 'c2', '50', T + 700),
      classPeriod: 'Period 1',
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-50')).toBe(
      true
    );
    expect(env.stub.get('quiz_sessions/a1')?.periodNames).toContain('Period 1');
  });

  it('keeps the source key when the kept name is taken by another row', async () => {
    const data = renamedClass();
    data['quiz_sessions/a1/responses/pin-p1-42'] = {
      ...pinRow('anon11', 'c9', '42', T + 120),
      classPeriod: 'P-1',
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-42')).toMatchObject({
      studentUid: 'anon11',
      classId: 'c9',
      submittedAt: T + 120,
    });
    expect(
      env.stub.get('quiz_sessions/a1/responses/pin-period_1-42')
    ).toMatchObject({
      studentUid: 'anon8',
      classId: 'c1',
      classPeriod: 'Period 1',
      answers: [
        {
          artifacts: [
            { storagePath: 'quiz_response_media/a1/pin-period_1-42/x.webm' },
          ],
        },
      ],
    });
    for (const path of ['quiz_sessions/a1', 'users/t1/quiz_assignments/a1'])
      expect(env.stub.get(path)?.periodNames).toContain('Period 1');
  });

  it('only re-keys a row filed under its own class name', async () => {
    const data = renamedClass();
    data['quiz_sessions/a2/responses/pin-first-44'] = {
      ...pinRow('anon12', 'c1', '44', T + 650),
      classPeriod: 'First',
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(true);
    expect(
      env.stub.get('quiz_sessions/a1/responses/pin-first-44')
    ).toMatchObject({ studentUid: 'anon12', classPeriod: 'First' });
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-44')).toBe(false);
  });

  it("labels a source class's access row with the kept name", async () => {
    const data = renamedClass();
    data['quiz_sessions/a2'].periodAccess = {
      c1: { label: 'Period 1', state: 'closed', closedAt: T },
    };
    const env = setup(data);
    await applyMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
      targetId: 'a1',
      keep: { u2: 'a1' },
    });
    const session = env.stub.get('quiz_sessions/a1') as {
      periodNames: string[];
      periodAccess: Record<string, { label: string; state: string }>;
    };
    expect(session.periodNames).not.toContain('Period 1');
    expect(
      Object.keys(session.periodAccess).filter(
        (k) => session.periodAccess[k].label === 'P1'
      )
    ).toEqual(['c1']);
    expect(session.periodAccess.c1).toMatchObject({
      label: 'P1',
      state: 'closed',
    });
  });

  it('re-keys the same way when a stopped merge runs again', async () => {
    const env = setup(renamedClass());
    let stop = true;
    env.deps.pointerUids = () => {
      if (stop) {
        stop = false;
        throw new Error('stopped');
      }
      return [];
    };
    const run = (keep: Record<string, string>) =>
      applyMerge(env.deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep,
      });
    await expect(run({ u2: 'a1' })).rejects.toThrow('stopped');
    expect(env.stub.has('quiz_sessions/a2')).toBe(true);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-p1-42')).toBe(true);
    const p = await previewMerge(env.deps, teacher, {
      assignmentIds: ['a1', 'a2'],
    });
    if (!p.ok) throw new Error('blocked');
    expect(p.conflicts.map((c) => c.responseKey)).toContain('pin-p1-42');
    await run({ u2: 'a1', u3: 'a1', 'pin-p1-42': 'a2' });
    expect(env.stub.has('quiz_sessions/a2')).toBe(false);
    expect(env.stub.has('quiz_sessions/a1/responses/pin-period_1-42')).toBe(
      false
    );
    expect(env.stub.get('quiz_sessions/a1/responses/pin-p1-42')).toMatchObject({
      studentUid: 'anon8',
      classPeriod: 'P1',
    });
    expect(env.stub.get('quiz_sessions/a1/seats/anon8')).toEqual({
      responseKey: 'pin-p1-42',
    });
    expect([
      ...(env.stub.get('quiz_sessions/a1')?.periodNames as string[]),
    ]).not.toContain('Period 1');
  });

  it('sweeps a session whose assignment a stopped merge already removed, on a retry', async () => {
    const data = seed();
    delete data['users/t1/quiz_assignments/a2'];
    const { stub, deps } = setup(data);
    await expect(
      applyMerge(deps, teacher, {
        assignmentIds: ['a1', 'a2'],
        targetId: 'a1',
        keep: { u2: 'a1' },
      })
    ).rejects.toMatchObject({ message: 'not-found' });
    expect(stub.has('quiz_sessions/a2')).toBe(false);
    expect(stub.has('quiz_join_codes/CODEa2/sessions/a2')).toBe(false);
    expect(stub.has('quiz_sessions/a1')).toBe(true);
  });
});
