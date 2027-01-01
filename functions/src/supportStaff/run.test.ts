import { describe, it, expect, vi } from 'vitest';

vi.mock('firebase-functions/v2/https', () => ({
  HttpsError: class HttpsError extends Error {
    code: string;
    details: unknown;
    constructor(code: string, message: string, details?: unknown) {
      super(message);
      this.code = code;
      this.details = details;
    }
  },
  onCall: (_o: unknown, h: unknown) => h,
}));
vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: () => undefined,
  onDocumentDeleted: () => undefined,
}));
vi.mock('../functionsInit', () => ({}));
vi.mock('../firebaseAdmin', async () => {
  const { FieldPath, FieldValue: Value } =
    await import('firebase-admin/firestore');
  return {
    firestore: Object.assign(() => ({}), { FieldPath, FieldValue: Value }),
  };
});

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import {
  handlePaperCopy,
  handleRunAction,
  handleSavePaperCopyBatch,
  handleRunLive,
  type RunDeps,
} from './run';
import {
  SUPPORT_STAFF_RUN_FEATURE_ID,
  schoolYearOf,
  supportStaffGrantId,
} from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const STAFF = 'para@orono.k12.mn.us';
const T = 'teacher-1';
const R = 'roster-1';
const C = 'class-1';
const uid = (sid: string) => `uid-${sid}`;
const caller = { uid: 'staff-uid', email: STAFF, name: 'Pat Para' };

const grant = (sid: string, over: StubData = {}): [string, StubData] => [
  `support_staff_grants/${supportStaffGrantId(typeof over.staffEmail === 'string' ? over.staffEmail : STAFF, T, R, sid)}`,
  {
    staffEmail: STAFF,
    teacherUid: T,
    rosterId: R,
    classlinkClassId: C,
    studentSourcedId: sid,
    route: 'teacher',
    approval: 'approved',
    caseloadId: null,
    addedByEmail: 'teacher@orono.k12.mn.us',
    addedAt: NOW - 86_400_000,
    schoolYear: YEAR,
    ...over,
  },
];

const response = (sid: string, over: StubData = {}): [string, StubData] => [
  `quiz_sessions/q1/responses/${uid(sid)}`,
  {
    studentUid: uid(sid),
    classId: C,
    status: 'in-progress',
    answers: [{ questionId: 'a', answer: '1', status: 'draft' }],
    completedAttempts: 0,
    ...over,
  },
];

function seed(extra: [string, StubData][] = []): Record<string, StubData> {
  return Object.fromEntries([
    grant('s1'),
    grant('s2', { staffEmail: 'other@orono.k12.mn.us' }),
    [
      'quiz_sessions/q1',
      {
        teacherUid: T,
        quizTitle: 'Fractions check',
        quizId: 'quiz-1',
        classIds: [C],
        rosterIds: [R],
        createdAt: NOW - 3_600_000,
        status: 'active',
        sessionMode: 'student',
        timeLimitMinutes: 30,
        publicQuestions: [
          { id: 'a', text: 'One?', choices: ['1', '2'] },
          { id: 'b', text: 'Two?', choices: ['1', '2'] },
        ],
      },
    ],
    [
      'writing_assignment_sessions/w1',
      {
        teacherUid: T,
        title: 'Essay',
        classIds: [C],
        rosterIds: [R],
        createdAt: NOW - 3_600_000,
        status: 'active',
      },
    ],
    response('s1'),
    response('s2'),
    ['admin_settings/paper_answer_sheets', { enabled: true }],
    ...extra,
  ]);
}

const deps = (over: Partial<RunDeps> = {}): RunDeps => ({
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: uid,
  featureOn: () => Promise.resolve(true),
  timeMultiplier: () => Promise.resolve(undefined),
  ...over,
});

const quiz = (sid: string, extra: StubData = {}) => ({
  teacherUid: T,
  rosterId: R,
  kind: 'quiz',
  sessionId: 'q1',
  studentSourcedId: sid,
  ...extra,
});

const run = (
  stub: ReturnType<typeof makeStubFirestore>,
  action: Parameters<typeof handleRunAction>[3],
  data: unknown,
  d = deps()
) => handleRunAction(stub.db as unknown as Firestore, caller, data, action, d);

const logs = (stub: ReturnType<typeof makeStubFirestore>) =>
  [...stub.store.entries()]
    .filter(([p]) => p.startsWith('support_staff_log/'))
    .map(([, d]) => d);

describe('run action gates', () => {
  const ACTIONS = [
    'reopen',
    'unlock',
    'pause',
    'resume',
    'end',
    'add-time',
  ] as const;

  it('refuses a caller with no grant, and writes nothing', async () => {
    const stub = makeStubFirestore(seed());
    for (const action of ACTIONS)
      await expect(
        handleRunAction(
          stub.db as unknown as Firestore,
          { ...caller, email: 'nobody@orono.k12.mn.us' },
          quiz('s1', { minutes: 5 }),
          action,
          deps()
        )
      ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
  });

  it("refuses a student the caller's grant does not cover", async () => {
    const stub = makeStubFirestore(seed());
    for (const action of ACTIONS)
      await expect(
        run(stub, action, quiz('s2', { minutes: 5 }))
      ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
    expect(stub.get(`quiz_sessions/q1/responses/${uid('s2')}`)).toMatchObject({
      status: 'in-progress',
    });
  });

  it('refuses when either flag is off', async () => {
    const stub = makeStubFirestore(seed());
    for (const off of ['support-staff', SUPPORT_STAFF_RUN_FEATURE_ID])
      for (const action of ACTIONS)
        await expect(
          run(
            stub,
            action,
            quiz('s1', { minutes: 5 }),
            deps({ featureOn: (id) => Promise.resolve(id !== off) })
          )
        ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
  });

  it('refuses when the live class check fails, a pending grant, and another teacher', async () => {
    const stub = makeStubFirestore(seed());
    await expect(
      run(
        stub,
        'pause',
        quiz('s1'),
        deps({ classLive: () => Promise.resolve(false) })
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      run(stub, 'pause', quiz('s1', { teacherUid: 'teacher-2' }))
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const pending = makeStubFirestore({
      ...seed(),
      ...Object.fromEntries([grant('s1', { approval: 'pending' })]),
    });
    await expect(run(pending, 'pause', quiz('s1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(stub.writes).toEqual([]);
  });

  it('refuses work the student was not given', async () => {
    const stub = makeStubFirestore(
      seed([
        [
          `student_assignments/${uid('s1')}/items/q1`,
          { kind: 'quiz', sessionId: 'q1', teacherUid: T, excluded: true },
        ],
      ])
    );
    await expect(run(stub, 'pause', quiz('s1'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });

  it('rejects other kinds and bad minutes', async () => {
    const stub = makeStubFirestore(seed());
    await expect(
      run(stub, 'pause', quiz('s1', { kind: 'video-activity' }))
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    for (const minutes of [0, 121, 2.5, '5'])
      await expect(
        run(stub, 'add-time', quiz('s1', { minutes }))
      ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('quiz run actions', () => {
  const path = `quiz_sessions/q1/responses/${uid('s1')}`;

  it('refuses a pause or resume that changes nothing, without a log entry', async () => {
    const stub = makeStubFirestore(seed());
    await expect(run(stub, 'resume', quiz('s1'))).rejects.toMatchObject({
      details: { reason: 'no-change' },
    });
    await run(stub, 'pause', quiz('s1'));
    await expect(run(stub, 'pause', quiz('s1'))).rejects.toMatchObject({
      details: { reason: 'no-change' },
    });
    expect(logs(stub).map((l) => l.action)).toEqual(['run-pause']);
  });

  it.each([
    ['quiz', 'quiz_assignments/q1', path],
    [
      'writing',
      'writing_assignment_records/w1',
      `writing_assignment_sessions/w1/responses/${uid('s1')}`,
    ],
  ])(
    'keeps the support person off the %s doc the student reads and names them on the teacher copy',
    async (kind, record, responsePath) => {
      const stub = makeStubFirestore(
        seed([
          [`users/${T}/${record}`, { targetMode: 'class' }],
          [
            `writing_assignment_sessions/w1/responses/${uid('s1')}`,
            { studentUid: uid('s1'), classId: C, status: 'draft', html: 'Hi' },
          ],
        ])
      );
      await run(
        stub,
        'end',
        quiz('s1', { kind, sessionId: kind === 'quiz' ? 'q1' : 'w1' })
      );
      expect(JSON.stringify(stub.get(responsePath))).not.toContain('Pat Para');
      expect(stub.get(responsePath)?.supportAction).toEqual({
        action: 'end',
        at: NOW,
      });
      expect(stub.get(`users/${T}/${record}`)).toEqual({
        targetMode: 'class',
        supportActors: { [uid('s1')]: { at: NOW, name: 'Pat Para' } },
      });
    }
  );

  it.each([
    ['the name', 'quiz', 'users/'],
    ['the log entry', 'quiz', 'support_staff_log/'],
    ['the name', 'writing', 'users/'],
    ['the log entry', 'writing', 'support_staff_log/'],
  ])(
    'adds time once when saving %s for a %s fails and staff try again',
    async (_what, kind, failing) => {
      const writingPath = `writing_assignment_sessions/w1/responses/${uid('s1')}`;
      const stub = makeStubFirestore(
        seed([
          [`users/${T}/quiz_assignments/q1`, {}],
          [`users/${T}/writing_assignment_records/w1`, {}],
          [
            writingPath,
            {
              studentUid: uid('s1'),
              classId: C,
              status: 'draft',
              html: 'Hi',
              deadlineAt: NOW + 60_000,
            },
          ],
        ])
      );
      const data = quiz('s1', {
        kind,
        sessionId: kind === 'quiz' ? 'q1' : 'w1',
        minutes: 5,
      });
      stub.hooks.beforeWrite = (_op, p) => {
        if (p.startsWith(failing)) throw new Error('unavailable');
      };
      await expect(run(stub, 'add-time', data)).rejects.toThrow('unavailable');
      stub.hooks.beforeWrite = undefined;
      await run(stub, 'add-time', data);
      if (kind === 'quiz')
        expect(stub.get(path)?.supportRun).toEqual({ extraMs: 300_000 });
      else expect(stub.get(writingPath)?.deadlineAt).toBe(NOW + 360_000);
      expect(logs(stub)).toHaveLength(1);
    }
  );

  it('pauses, resumes with the held time added back, and logs both', async () => {
    const stub = makeStubFirestore(seed());
    await run(stub, 'pause', quiz('s1'));
    expect(stub.get(path)).toMatchObject({
      supportRun: { pausedAt: NOW, extraMs: 0 },
      supportAction: { action: 'pause', at: NOW },
    });
    await run(stub, 'resume', quiz('s1'), deps({ now: NOW + 60_000 }));
    expect(stub.get(path)?.supportRun).toEqual({ extraMs: 60_000 });
    expect(logs(stub).map((l) => l.action)).toEqual([
      'run-pause',
      'run-resume',
    ]);
    expect(logs(stub)[0]).toMatchObject({
      actorEmail: STAFF,
      teacherUid: T,
      classlinkClassId: C,
      studentSourcedId: 's1',
      detail: { kind: 'quiz', sessionId: 'q1' },
      schoolYear: YEAR,
    });
    expect(
      stub.get(`quiz_sessions/q1/responses/${uid('s2')}`)
    ).not.toHaveProperty('supportRun');
    expect(stub.get('quiz_sessions/q1')).toMatchObject({ status: 'active' });
  });

  it('adds time on a timed quiz only', async () => {
    const stub = makeStubFirestore(seed());
    await run(stub, 'add-time', quiz('s1', { minutes: 10 }));
    await run(stub, 'add-time', quiz('s1', { minutes: 5 }));
    expect(stub.get(path)?.supportRun).toEqual({ extraMs: 15 * 60_000 });
    expect(logs(stub)[0].detail).toMatchObject({ minutes: 10 });
    const untimed = seed();
    delete untimed['quiz_sessions/q1'].timeLimitMinutes;
    await expect(
      run(makeStubFirestore(untimed), 'add-time', quiz('s1', { minutes: 5 }))
    ).rejects.toMatchObject({ details: { reason: 'not-timed' } });
  });

  it('ends the attempt the way Submit for student does', async () => {
    const stub = makeStubFirestore(seed());
    await run(stub, 'end', quiz('s1'));
    expect(stub.get(path)).toMatchObject({
      status: 'completed',
      submittedAt: NOW,
      completedAttempts: 1,
      unlocked: false,
      answers: [{ questionId: 'a', status: 'submitted' }],
      supportAction: { action: 'end' },
    });
    await expect(run(stub, 'end', quiz('s1'))).rejects.toMatchObject({
      details: { reason: 'submitted' },
    });
  });

  it.each([
    ['reopen', FieldValue.delete()],
    ['unlock', { mode: 'hidden', publishedAt: 1 }],
  ] as const)('keeps the right results setting on %s', async (action, kept) => {
    const stub = makeStubFirestore(
      seed([
        response('s1', {
          status: 'completed',
          completedAttempts: 1,
          resultsOverride: { mode: 'hidden', publishedAt: 1 },
        }),
      ])
    );
    await run(stub, action, quiz('s1'));
    expect(stub.get(path)?.resultsOverride).toEqual(kept);
    expect(stub.get(path)?.['resultsOverride.revealedAnswers']).toEqual(
      action === 'unlock' ? FieldValue.delete() : undefined
    );
  });

  it('lets a student in on their own doc alone when the session hides times', async () => {
    const s = seed([
      response('s1', { status: 'completed', completedAttempts: 1, score: 80 }),
    ]);
    Object.assign(s['quiz_sessions/q1'], {
      periodAccess: { [C]: { state: 'closed' } },
      studentTimesHidden: true,
    });
    const stub = makeStubFirestore(s);
    await run(stub, 'reopen', quiz('s1'));
    const until = NOW + 30 * 60_000;
    expect(stub.get('quiz_sessions/q1')).not.toHaveProperty('studentAccess');
    expect(
      stub.get(`quiz_sessions/q1/student_times/${uid('s1')}`)
    ).toMatchObject({
      studentAccess: { [uid('s1')]: until },
      studentLetIn: { [uid('s1')]: { at: NOW, until } },
    });
  });

  it('reopens a submitted attempt and lets the student in when the Class is closed', async () => {
    const s = seed([
      response('s1', {
        status: 'completed',
        completedAttempts: 1,
        score: 80,
        submittedAt: NOW - 1000,
        answers: [{ questionId: 'a', answer: '1', isCorrect: true }],
      }),
      [`quiz_attempt_ledger/q1__${uid('s1')}`, { completedAttempts: 1 }],
    ]);
    s['quiz_sessions/q1'].periodAccess = { [C]: { state: 'closed' } };
    const gradePath = path.replace('/responses/', '/grades/');
    s[gradePath] = { score: 80, attempt: 1, updatedAt: NOW - 500 };
    const stub = makeStubFirestore(s);
    await run(stub, 'reopen', quiz('s1'));
    expect(stub.has(gradePath)).toBe(false);
    expect(stub.get(path)).toMatchObject({
      status: 'in-progress',
      score: null,
      completedAttempts: 0,
      unlocked: true,
      unlockKind: 'reopen',
      answers: [{ questionId: 'a', answer: '1' }],
      supportAction: { action: 'reopen' },
    });
    expect((stub.get(path)?.answers as StubData[])[0]).not.toHaveProperty(
      'isCorrect'
    );
    expect(stub.get(`quiz_attempt_ledger/q1__${uid('s1')}`)).toEqual({
      completedAttempts: 0,
    });
    const session = stub.get('quiz_sessions/q1');
    expect(session?.studentAccess).toEqual({ [uid('s1')]: NOW + 30 * 60_000 });
    expect(
      stub.get(`quiz_sessions/q1/student_times/${uid('s1')}`)?.studentAccess
    ).toEqual(session?.studentAccess);
    expect(session?.studentLetIn).toEqual({
      [uid('s1')]: { at: NOW, until: NOW + 30 * 60_000 },
    });
    expect(session?.periodAccess).toEqual({ [C]: { state: 'closed' } });
    expect(session?.status).toBe('active');
  });

  it.each([
    ['reopen', 'added time', { extraMs: 5 * 60_000 }],
    ['unlock', 'added time', { extraMs: 5 * 60_000 }],
    ['reopen', 'a folded pause', { extraMs: 20 * 60_000 }],
    ['unlock', 'a held pause', { extraMs: 0, pausedAt: NOW - 60_000 }],
  ] as const)(
    '%s clears %s and restarts the clock so no time is lost',
    async (action, _kind, supportRun) => {
      const stub = makeStubFirestore(
        seed([
          response('s1', {
            status: 'completed',
            completedAttempts: 1,
            attemptStartedAt: NOW - 29 * 60_000,
            supportRun,
          }),
        ])
      );
      await run(stub, action, quiz('s1'));
      expect(stub.get(path)?.supportRun).toEqual(FieldValue.delete());
      expect(stub.get(path)?.attemptStartedAt).toEqual(
        FieldValue.serverTimestamp()
      );
      expect(stub.get(path)?.timeUp).toEqual(FieldValue.delete());
    }
  );

  it.each(['reopen', 'unlock'] as const)(
    '%s keeps the running clock when no time was held',
    async (action) => {
      const stub = makeStubFirestore(
        seed([
          response('s1', {
            status: 'completed',
            completedAttempts: 1,
            attemptStartedAt: NOW - 10 * 60_000,
            supportRun: { extraMs: 0 },
          }),
        ])
      );
      await run(stub, action, quiz('s1'));
      expect(stub.get(path)?.supportRun).toEqual(FieldValue.delete());
      expect(stub.get(path)?.attemptStartedAt).toBe(NOW - 10 * 60_000);
    }
  );

  it.each([
    [undefined, 35, true],
    [1.5, 35, false],
    [1.5, 46, true],
    [2, 59, false],
    [2, 61, true],
    ['unlimited', 600, false],
  ] as const)(
    'with %s time at minute %i of 30, restarting the clock is %s',
    async (multiplier, minutes, restarts) => {
      const startedAt = NOW - minutes * 60_000;
      const seeded = seed([
        response('s1', {
          status: 'completed',
          completedAttempts: 1,
          attemptStartedAt: startedAt,
        }),
      ]);
      seeded['quiz_sessions/q1'].sessionMode = 'student';
      seeded['quiz_sessions/q1'].timeLimitMinutes = 30;
      const stub = makeStubFirestore(seeded);
      await run(
        stub,
        'reopen',
        quiz('s1'),
        deps({ timeMultiplier: () => Promise.resolve(multiplier) })
      );
      expect(stub.get(path)?.attemptStartedAt).toEqual(
        restarts ? FieldValue.serverTimestamp() : startedAt
      );
    }
  );

  it('never reopens an ended quiz or an attempt still in progress', async () => {
    const ended = seed([response('s1', { status: 'completed' })]);
    ended['quiz_sessions/q1'].status = 'ended';
    await expect(
      run(makeStubFirestore(ended), 'reopen', quiz('s1'))
    ).rejects.toMatchObject({ details: { reason: 'ended' } });
    await expect(
      run(makeStubFirestore(seed()), 'unlock', quiz('s1'))
    ).rejects.toMatchObject({ details: { reason: 'not-submitted' } });
  });
});

describe('live view and paper copy', () => {
  const liveDeps = {
    ...deps(),
    quizQuestions: () =>
      Promise.resolve([
        { id: 'a', correctAnswer: '1' },
        { id: 'b', correctAnswer: '2' },
      ]),
    scorer: () => Promise.resolve(null),
  };

  it("returns only the one student's row, without device fields", async () => {
    const stub = makeStubFirestore(
      seed([
        response('s1', {
          pin: '1234',
          handRaisedAt: NOW,
          tabSwitchWarnings: 2,
          tabExits: [{ at: 1 }],
        }),
      ])
    );
    const live = await handleRunLive(
      stub.db as unknown as Firestore,
      caller,
      quiz('s1', { withQuestions: true }),
      liveDeps
    );
    expect(live).toMatchObject({
      kind: 'quiz',
      row: { sourcedId: 's1', status: 'inProgress' },
      handRaised: true,
      tabWarnings: 2,
      paused: false,
      timed: true,
      questions: [{ id: 'a', correctAnswer: '1' }],
    });
    expect(live.response).not.toHaveProperty('pin');
    expect(live.response).not.toHaveProperty('tabExits');
    await expect(
      handleRunLive(
        stub.db as unknown as Firestore,
        caller,
        quiz('s2'),
        liveDeps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleRunLive(stub.db as unknown as Firestore, caller, quiz('s1'), {
        ...liveDeps,
        featureOn: (id) => Promise.resolve(id !== SUPPORT_STAFF_RUN_FEATURE_ID),
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
  });

  it.each([
    [
      'the teacher copy',
      { action: 'pause', at: 9 },
      { at: 9, name: 'Pat Para' },
    ],
    [
      'a mark saved before names moved',
      { action: 'pause', at: 9, byName: 'Pat Para' },
      undefined,
    ],
  ])(
    'names the support person in the live view from %s',
    async (_from, supportAction, actor) => {
      const stub = makeStubFirestore(
        seed([
          response('s1', { supportAction }),
          [
            `users/${T}/quiz_assignments/q1`,
            actor ? { supportActors: { [uid('s1')]: actor } } : {},
          ],
        ])
      );
      const live = await handleRunLive(
        stub.db as unknown as Firestore,
        caller,
        quiz('s1'),
        liveDeps
      );
      expect(live.response).toMatchObject({
        supportAction: { action: 'pause', at: 9, byName: 'Pat Para' },
      });
    }
  );

  it("builds the paper copy from the student-safe questions and the student's subset", async () => {
    const stub = makeStubFirestore(
      seed([
        [
          `student_assignments/${uid('s1')}/items/q1`,
          {
            kind: 'quiz',
            sessionId: 'q1',
            teacherUid: T,
            classId: C,
            override: { questionIds: ['b'], timeMultiplier: 2 },
          },
        ],
      ])
    );
    const paperDeps = {
      ...deps(),
      rosterRow: seatRow,
      sessionContent: (_r: unknown, session: StubData) =>
        Promise.resolve(session),
    };
    const copy = await handlePaperCopy(
      stub.db as unknown as Firestore,
      caller,
      quiz('s1'),
      paperDeps
    );
    expect(copy.title).toBe('Fractions check');
    expect(copy.questions).toEqual([
      { id: 'b', text: 'Two?', choices: ['1', '2'] },
    ]);
    expect(copy.override).toEqual({ questionIds: ['b'] });
    expect(copy.seat).toEqual(SEAT);
    expect(stub.writes).toEqual([]);
    await expect(
      handlePaperCopy(
        stub.db as unknown as Firestore,
        caller,
        quiz('s2'),
        paperDeps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handlePaperCopy(stub.db as unknown as Firestore, caller, quiz('s1'), {
        ...paperDeps,
        featureOn: () => Promise.resolve(false),
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handlePaperCopy(stub.db as unknown as Firestore, caller, quiz('s1'), {
        ...paperDeps,
        rosterRow: () => Promise.resolve(null),
      })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'no-roster-row' },
    });
    stub.store.set('admin_settings/paper_answer_sheets', { enabled: false });
    await expect(
      handlePaperCopy(
        stub.db as unknown as Firestore,
        caller,
        quiz('s1'),
        paperDeps
      )
    ).rejects.toMatchObject({ details: { reason: 'paper-off' } });
  });
});

const SEAT = {
  rosterId: R,
  studentId: 'row-7',
  firstName: 'Ana',
  lastName: 'Lopez',
};
const seatRow = (teacherUid: string, rosterId: string, sid: string) =>
  Promise.resolve(
    teacherUid === T && rosterId === R && sid === 's1' ? SEAT : null
  );

describe('saving a staff paper copy', () => {
  const batch = (over: StubData = {}): StubData => ({
    id: 'batch-1',
    quizId: 'quiz-1',
    rosterIds: [R],
    questionCount: 2,
    choiceCount: 2,
    seats: { 1: { rosterId: R, studentId: 'row-7' } },
    spareSeats: [],
    pagesPerSheet: 1,
    printedGroup: { number: 0, answerChoices: 'all', single: true },
    createdAt: 1,
    ...over,
  });
  const store = () =>
    makeStubFirestore(
      seed([[`users/${T}/quiz_assignments/q1`, { paperCopyBatchIds: ['old'] }]])
    );
  const save = (
    stub: ReturnType<typeof makeStubFirestore>,
    sid: string,
    b: StubData
  ) =>
    handleSavePaperCopyBatch(
      stub.db as unknown as Firestore,
      caller,
      quiz(sid, { batch: b }),
      {
        ...deps(),
        rosterRow: seatRow,
        sessionContent: (_r: unknown, session: StubData) =>
          Promise.resolve(session),
      }
    );
  const mcMap = (questionId: string, sheetRow: number) => ({
    page: 1,
    grid: 2,
    items: [
      {
        kind: 'mc',
        questionId,
        sheetRow,
        label: String(sheetRow + 1),
        originMm: { x: 0, y: 0 },
      },
    ],
  });

  const rubricMaps = (rubric: Record<string, unknown>) => [
    mcMap('a', 0),
    {
      page: 2,
      grid: 2,
      orientation: 'landscape',
      items: [{ kind: 'rubric', questionId: 'a', label: '1', ...rubric }],
    },
  ];

  it("saves the stack to the teacher's account and links it to the assignment", async () => {
    const stub = store();
    await save(stub, 's1', batch());
    expect(stub.store.get(`users/${T}/paper_batches/batch-1`)).toMatchObject({
      quizId: 'quiz-1',
      seats: { 1: { rosterId: R, studentId: 'row-7' } },
      createdAt: NOW,
    });
    expect(
      stub.store.get(`users/${T}/quiz_assignments/q1`)?.paperCopyBatchIds
    ).toEqual(['old', 'batch-1']);
    expect(logs(stub).map((l) => l.action)).toEqual(['run-paper-copy']);
  });

  it.each([
    ['another quiz', { quizId: 'quiz-2' }],
    ['another student', { seats: { 1: { rosterId: R, studentId: 'row-8' } } }],
    [
      'a second seat',
      {
        seats: {
          1: { rosterId: R, studentId: 'row-7' },
          2: { rosterId: R, studentId: 'row-8' },
        },
      },
    ],
    [
      'too many spare sheets',
      { spareSeats: Array.from({ length: 21 }, (_, i) => i + 2) },
    ],
    ['an answer key', { keySheetSeat: 2 }],
    ['a teammate stamp', { printedByName: 'Pat' }],
    ['a group stack', { printedGroup: { number: 1, answerChoices: 'all' } }],
    ['a path in the id', { id: 'a/b' }],
    ['a field the print never writes', { pendingReview: {} }],
    ['the same option on every letter', { choiceOrder: { a: ['1', '1'] } }],
    ['option text the question lacks', { choiceOrder: { a: ['1', '9'] } }],
    ['an order for an unknown question', { choiceOrder: { z: ['1', '2'] } }],
    ['an order that is not a list', { choiceOrder: { a: '1' } }],
    ['more rows than served questions', { questionCount: 3 }],
    ['a fractional row count', { questionCount: 1.5 }],
    ['a responses-only flag that is not true', { answersOnly: 'yes' }],
    ['responses-only without editor letters', { answersOnly: true }],
    [
      'page maps without the layout version',
      { pageMaps: [mcMap('a', 0)], pagesPerSheet: 1 },
    ],
    [
      'a page map for an unknown question',
      { pageMaps: [mcMap('z', 0)], layoutVersion: 2 },
    ],
    [
      'a page map row past the row count',
      { pageMaps: [mcMap('a', 2)], layoutVersion: 2 },
    ],
    [
      'a page count that disagrees with the maps',
      { pageMaps: [mcMap('a', 0)], layoutVersion: 2, pagesPerSheet: 2 },
    ],
    [
      'a rubric item with a text size the planner never picks',
      {
        pageMaps: rubricMaps({ textPt: '9pt" onclick="alert(1)' }),
        layoutVersion: 2,
        pagesPerSheet: 2,
      },
    ],
    [
      'a page item of an unknown kind',
      {
        pageMaps: [
          mcMap('a', 0),
          { page: 2, grid: 2, items: [{ kind: 'x', questionId: 'a' }] },
        ],
        layoutVersion: 2,
        pagesPerSheet: 2,
      },
    ],
    [
      'a page map with an unknown orientation',
      {
        pageMaps: [{ ...mcMap('a', 0), orientation: 'portrait' }],
        layoutVersion: 2,
      },
    ],
    [
      'a version serving an unknown question',
      { versions: [{ label: '', servedQuestionIds: ['z'], swaps: {} }] },
    ],
  ])('refuses %s', async (_label, over) => {
    const stub = store();
    await expect(save(stub, 's1', batch(over))).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(stub.writes).toEqual([]);
  });

  it('keeps a copy with a planned rubric page', async () => {
    const stub = store();
    await save(
      stub,
      's1',
      batch({
        pageMaps: rubricMaps({ textPt: 8.5 }),
        layoutVersion: 2,
        pagesPerSheet: 2,
      })
    );
    expect(stub.store.get(`users/${T}/paper_batches/batch-1`)).toMatchObject({
      pagesPerSheet: 2,
    });
  });

  it('keeps a copy whose rows all come from the served questions', async () => {
    const stub = store();
    await save(
      stub,
      's1',
      batch({
        choiceOrder: { a: ['2', '1'], b: ['1', '2'] },
        pageMaps: [mcMap('b', 0)],
        layoutVersion: 2,
        answersOnly: true,
        editorLetters: true,
      })
    );
    expect(stub.store.get(`users/${T}/paper_batches/batch-1`)).toMatchObject({
      choiceOrder: { a: ['2', '1'], b: ['1', '2'] },
      layoutVersion: 2,
    });
  });

  it.each([
    ['without', ['2', '1']],
    ['with', ['2', '', '1']],
  ])(
    'keeps a copy of a question with a blank option, %s the blank in its order',
    async (_label, order) => {
      const stub = store();
      stub.store.set('quiz_sessions/q1', {
        ...stub.store.get('quiz_sessions/q1'),
        publicQuestions: [{ id: 'a', text: 'One?', choices: ['1', '', '2'] }],
      });
      await save(
        stub,
        's1',
        batch({ questionCount: 1, choiceOrder: { a: order } })
      );
      expect(stub.store.has(`users/${T}/paper_batches/batch-1`)).toBe(true);
    }
  );

  it('refuses an order that leaves out one of the options', async () => {
    const stub = store();
    await expect(
      save(stub, 's1', batch({ choiceOrder: { a: ['1'] } }))
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('keeps a matching question whose terms each take a row', async () => {
    const stub = store();
    stub.store.set('quiz_sessions/q1', {
      ...stub.store.get('quiz_sessions/q1'),
      publicQuestions: [
        { id: 'a', text: 'One?', choices: ['1', '2'] },
        {
          id: 'm',
          type: 'Matching',
          text: 'Match',
          matchingLeft: ['Cat', 'Cow', 'Hen'],
          matchingRight: ['Moo', 'Meow', 'Cluck', 'Oink'],
        },
      ],
    });
    const map = {
      page: 1,
      grid: 2,
      items: [
        mcMap('a', 0).items[0],
        ...[0, 1, 2].map((part) => ({
          ...mcMap('m', part + 1).items[0],
          group: 'match',
          part,
        })),
      ],
    };
    await save(
      stub,
      's1',
      batch({
        choiceOrder: { a: ['1', '2'], m: ['Oink', 'Moo', 'Cluck', 'Meow'] },
        pageMaps: [map],
        layoutVersion: 2,
      })
    );
    expect(stub.store.has(`users/${T}/paper_batches/batch-1`)).toBe(true);
    const twice = {
      ...map,
      items: map.items.map((it, i) => (i === 3 ? { ...it, sheetRow: 2 } : it)),
    };
    const again = store();
    again.store.set('quiz_sessions/q1', stub.store.get('quiz_sessions/q1')!);
    await expect(
      save(again, 's1', batch({ pageMaps: [twice], layoutVersion: 2 }))
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  describe("a student's own subset and hidden choices", () => {
    const subsetStore = (override: StubData) => {
      const stub = makeStubFirestore(
        seed([
          [`users/${T}/quiz_assignments/q1`, {}],
          [
            `student_assignments/${uid('s1')}/items/q1`,
            {
              kind: 'quiz',
              sessionId: 'q1',
              teacherUid: T,
              classId: C,
              override,
            },
          ],
        ])
      );
      stub.store.set('quiz_sessions/q1', {
        ...stub.store.get('quiz_sessions/q1'),
        publicQuestions: [
          { id: 'a', text: 'One?', choices: ['1', '2', '3'] },
          { id: 'b', text: 'Two?', choices: ['1', '2'] },
          { id: 'c', text: 'Three?', choices: ['x', 'y', 'z'] },
        ],
      });
      return stub;
    };
    const override = {
      questionIds: ['c', 'b'],
      hiddenOptionIdsByQuestion: { a: ['3'], c: ['z'] },
    };
    const group = {
      number: 0,
      answerChoices: 'all',
      single: true,
      hiddenChoices: { a: ['3'], c: ['z'] },
      questionIds: ['c', 'b'],
    };
    const subsetVersion = {
      label: '',
      servedQuestionIds: ['c', 'b'],
      swaps: {},
    };
    const copy = (over: StubData = {}) =>
      batch({
        questionCount: 2,
        choiceOrder: { c: ['y', 'x'], b: ['2', '1'] },
        printedGroup: group,
        versions: [subsetVersion],
        ...over,
      });

    it('keeps the copy the print dialog saves', async () => {
      const stub = subsetStore(override);
      await save(stub, 's1', copy());
      expect(stub.store.get(`users/${T}/paper_batches/batch-1`)).toMatchObject({
        versions: [subsetVersion],
        printedGroup: group,
      });
    });

    it.each([
      ['a question outside the subset', { choiceOrder: { a: ['1', '2'] } }],
      ['a hidden choice', { choiceOrder: { c: ['x', 'y', 'z'] } }],
      [
        'hidden choices that differ',
        { printedGroup: { ...group, hiddenChoices: {} } },
      ],
      [
        'a subset that differs',
        { printedGroup: { ...group, questionIds: ['b', 'c'] } },
      ],
      [
        'a printed group without the subset',
        { printedGroup: { ...group, questionIds: undefined } },
      ],
      [
        'a version serving other questions',
        { versions: [{ ...subsetVersion, servedQuestionIds: ['c'] }] },
      ],
      [
        'a version that swaps rows',
        { versions: [{ ...subsetVersion, swaps: { c: 'b' } }] },
      ],
      ['two versions', { versions: [subsetVersion, subsetVersion] }],
      ['a seat version map', { seatVersions: { 1: 0 } }],
    ])('refuses %s', async (_label, over) => {
      const stub = subsetStore(override);
      const b = copy(over);
      const g = b.printedGroup as StubData;
      if (g.questionIds === undefined) delete g.questionIds;
      await expect(save(stub, 's1', b)).rejects.toMatchObject({
        code: 'invalid-argument',
      });
      expect(stub.writes).toEqual([]);
    });

    it('refuses a version when the student has no subset', async () => {
      const stub = store();
      await expect(
        save(stub, 's1', batch({ versions: [subsetVersion] }))
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    });
  });

  it("refuses a student the caller isn't attached to", async () => {
    const stub = store();
    await expect(save(stub, 's2', batch())).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(stub.writes).toEqual([]);
  });

  it('never overwrites a saved stack', async () => {
    const stub = store();
    await save(stub, 's1', batch());
    await expect(save(stub, 's1', batch())).rejects.toBeTruthy();
    expect(
      stub.store.get(`users/${T}/quiz_assignments/q1`)?.paperCopyBatchIds
    ).toEqual(['old', 'batch-1']);
  });
});

describe('writing run actions', () => {
  const writing = (sid: string, extra: StubData = {}) => ({
    teacherUid: T,
    rosterId: R,
    kind: 'writing',
    sessionId: 'w1',
    studentSourcedId: sid,
    ...extra,
  });
  const path = `writing_assignment_sessions/w1/responses/${uid('s1')}`;
  const piece = (over: StubData = {}): [string, StubData] => [
    path,
    {
      studentUid: uid('s1'),
      classId: C,
      html: '<p>Hello there</p>',
      summary: {},
      status: 'draft',
      saveCount: 3,
      logChunk: 0,
      draftCount: 0,
      draftSeq: 0,
      ...over,
    },
  ];

  it('ends a draft as a frozen copy and reopens it for revising', async () => {
    const stub = makeStubFirestore(seed([piece()]));
    await run(stub, 'end', writing('s1'));
    expect(stub.get(path)).toMatchObject({
      status: 'turned-in',
      turnedInBy: 'teacher',
      draftCount: 1,
      supportAction: { action: 'end' },
    });
    expect(stub.get(`${path}/drafts/1`)).toMatchObject({
      html: '<p>Hello there</p>',
      turnedInBy: 'teacher',
    });
    await run(stub, 'reopen', writing('s1'));
    expect(stub.get(path)).toMatchObject({
      status: 'revising',
      supportAction: { action: 'reopen' },
    });
    expect(logs(stub).map((l) => l.action)).toEqual(['run-end', 'run-reopen']);
  });

  it('adds time to a timed piece and needs it before reopening past the clock', async () => {
    const stub = makeStubFirestore(
      seed([piece({ status: 'turned-in', deadlineAt: NOW - 1000 })])
    );
    await expect(run(stub, 'reopen', writing('s1'))).rejects.toMatchObject({
      details: { reason: 'time-up' },
    });
    await run(stub, 'add-time', writing('s1', { minutes: 10 }));
    expect(stub.get(path)?.deadlineAt).toBe(NOW + 600_000);
    await run(stub, 'reopen', writing('s1'));
    expect(stub.get(path)?.status).toBe('revising');
  });

  it('refuses Writing actions without a grant, for an ended assignment, and the quiz-only ones', async () => {
    const stub = makeStubFirestore(seed([piece({ status: 'turned-in' })]));
    await expect(run(stub, 'end', writing('s2'))).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(run(stub, 'pause', writing('s1'))).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    const ended = seed([piece({ status: 'turned-in' })]);
    ended['writing_assignment_sessions/w1'].status = 'ended';
    await expect(
      run(makeStubFirestore(ended), 'reopen', writing('s1'))
    ).rejects.toMatchObject({ details: { reason: 'ended' } });
  });
});
