import { describe, it, expect, vi } from 'vitest';

vi.mock('firebase-functions/v2/https', () => ({
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import {
  assignedInClass,
  dueAtForClass,
  sessionTargetsClass,
  buildCaseload,
  buildCaseloadStudent,
  buildCaseloadWork,
  markSeen,
  parseWorkInput,
  schoolYearStart,
  studentSessionView,
  pointerView,
  CASELOAD_STUDENT_KEY,
  SESSION_FIELDS,
} from './caseload';
import { schoolYearOf, supportStaffGrantId } from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const STAFF = 'para@orono.k12.mn.us';
const T = 'teacher-1';
const R = 'roster-1';
const C = 'class-1';
const uid = (sid: string) => `uid-${sid}`;
const LAKEVIEW_DOMAIN: StubData = {
  domain: '@lakeview.org',
  status: 'verified',
};

function grant(
  sid: string,
  over: Partial<Record<string, unknown>> = {}
): [string, StubData] {
  const g = {
    staffEmail: STAFF,
    teacherUid: T,
    rosterId: R,
    classlinkClassId: C,
    studentSourcedId: sid,
    route: 'teacher',
    approval: 'approved',
    caseloadId: null,
    addedByEmail: 'teacher@orono.k12.mn.us',
    addedAt: NOW - 10 * 86_400_000,
    schoolYear: YEAR,
    ...over,
  };
  return [
    `support_staff_grants/${supportStaffGrantId(String(g.staffEmail), String(g.teacherUid), String(g.rosterId), sid)}`,
    g,
  ];
}

const session = (over: StubData = {}): StubData => ({
  teacherUid: T,
  quizTitle: 'Fractions check',
  classIds: [C],
  rosterIds: [R],
  createdAt: NOW - 86_400_000,
  ...over,
});

const ASSIGNMENTS: Record<string, string> = {
  quiz_sessions: 'quiz_assignments',
  video_activity_sessions: 'video_activity_assignments',
};

function withAssignments(
  s: Record<string, StubData>
): Record<string, StubData> {
  const out = { ...s };
  for (const [path, data] of Object.entries(s)) {
    const [col, id, ...rest] = path.split('/');
    if (rest.length > 0 || !ASSIGNMENTS[col]) continue;
    out[`users/${String(data.teacherUid)}/${ASSIGNMENTS[col]}/${id}`] = {
      createdAt: data.createdAt,
    };
  }
  return out;
}

function seed(): Record<string, StubData> {
  return Object.fromEntries([
    grant('s1'),
    grant('s2'),
    grant('s3', { approval: 'pending' }),
    grant('s4', { schoolYear: '2025-26' }),
    grant('s5', { staffEmail: 'other@orono.k12.mn.us' }),
    [`users/${T}/rosters/${R}`, { name: 'Period 3 Math' }],
    ['quiz_sessions/q-class', session()],
    [
      'quiz_sessions/q-other-class',
      session({ classIds: ['class-9'], rosterIds: ['roster-9'] }),
    ],
    ['quiz_sessions/q-other-teacher', session({ teacherUid: 'teacher-2' })],
    ['quiz_sessions/q-old', session({ createdAt: schoolYearStart(NOW) - 1 })],
    [
      'quiz_sessions/q-one',
      session({ individualTargeting: true, classIds: [], rosterIds: [] }),
    ],
    [
      `student_assignments/${uid('s2')}/items/q-one`,
      { kind: 'quiz', sessionId: 'q-one', teacherUid: T, classId: C },
    ],
    [
      'video_activity_sessions/va-1',
      {
        teacherUid: T,
        assignmentName: 'Cells video',
        classIds: [C],
        createdAt: NOW - 1000,
      },
    ],
    [
      `student_assignments/${uid('s1')}/items/va-1`,
      {
        kind: 'video-activity',
        sessionId: 'va-1',
        teacherUid: T,
        classId: C,
        excluded: true,
      },
    ],
    [
      'quiz_sessions/q-class/responses/r1',
      {
        studentUid: uid('s1'),
        status: 'completed',
        answers: [{ questionId: 'a', answer: '1' }],
        submittedAt: NOW - 500,
      },
    ],
    [
      'quiz_sessions/q-class/responses/r3',
      { studentUid: uid('s3'), status: 'completed', answers: [] },
    ],
    [
      'video_activity_sessions/va-1/responses/x',
      { studentUid: uid('s2'), answers: [{}, {}] },
    ],
  ]);
}

const deps = {
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: uid,
  names: (ids: string[]) =>
    Promise.resolve(
      new Map(
        ids.map((id) => [
          id,
          { sourcedId: id, givenName: `G${id}`, familyName: `F${id}` },
        ])
      )
    ),
  teacherName: () => Promise.resolve('Ms. Lee'),
};

const workDeps = {
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: uid,
  quizQuestions: () =>
    Promise.resolve([{ id: 'a', text: 'Q', correctAnswer: '1' }]),
  scorer: () => Promise.resolve(null),
};

describe('buildCaseload', () => {
  it('lists only attached students and the work each was given', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const { classes } = await buildCaseload(
      db as unknown as Firestore,
      STAFF,
      deps
    );
    expect(classes).toHaveLength(1);
    const [c] = classes;
    expect(c.className).toBe('Period 3 Math');
    expect(c.students.map((s) => s.sourcedId).sort()).toEqual(['s1', 's2']);
    const byId = Object.fromEntries(
      c.work.map((w) => [w.sessionId, w.studentIds])
    );
    expect(byId).toEqual({
      'q-class': ['s1', 's2'],
      'q-one': ['s2'],
      'va-1': ['s2'],
    });
    expect(c.work.every((w) => w.isNew)).toBe(true);
  });

  it("finds work through this year's assignment docs only", async () => {
    const s = withAssignments(seed());
    s['quiz_sessions/q-no-date'] = session({ createdAt: undefined });
    s[`users/${T}/quiz_assignments/q-no-date`] = { createdAt: NOW - 5000 };
    s['mini_app_sessions/m-sess'] = {
      teacherUid: T,
      title: 'Fraction game',
      classIds: [C],
    };
    s[`users/${T}/miniapp_assignments/m-assign`] = {
      createdAt: NOW - 3000,
      sessionId: 'm-sess',
    };
    s['quiz_sessions/q-orphan'] = session();
    s['quiz_sessions/q-stale'] = session({ createdAt: NOW - 1000 });
    s[`users/${T}/quiz_assignments/q-stale`] = {
      createdAt: schoolYearStart(NOW) - 1,
    };
    const { db } = makeStubFirestore(s);
    const { classes } = await buildCaseload(
      db as unknown as Firestore,
      STAFF,
      deps
    );
    const work = new Map(classes[0].work.map((w) => [w.sessionId, w]));
    expect(work.get('q-no-date')?.createdAt).toBe(NOW - 5000);
    expect(work.has('m-sess')).toBe(true);
    expect(work.has('q-orphan')).toBe(false);
    expect(work.has('q-stale')).toBe(false);
  });

  it('returns nothing for staff with no live grant', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const { classes } = await buildCaseload(
      db as unknown as Firestore,
      'nobody@orono.k12.mn.us',
      deps
    );
    expect(classes).toEqual([]);
  });

  it('clears the new mark once opened, and never marks work older than the add', async () => {
    const s = seed();
    s['quiz_sessions/q-early'] = session({ createdAt: NOW - 20 * 86_400_000 });
    const { db } = makeStubFirestore(withAssignments(s));
    await markSeen(
      db as unknown as Firestore,
      STAFF,
      { teacherUid: T, rosterId: R, kind: 'quiz', sessionId: 'q-class' },
      NOW
    );
    const { classes } = await buildCaseload(
      db as unknown as Firestore,
      STAFF,
      deps
    );
    const isNew = Object.fromEntries(
      classes[0].work.map((w) => [w.sessionId, w.isNew])
    );
    expect(isNew['q-class']).toBe(false);
    expect(isNew['q-early']).toBe(false);
    expect(isNew['q-one']).toBe(true);
  });
});

describe('buildCaseloadStudent', () => {
  const studentDeps = { ...deps, scorer: () => Promise.resolve(null) };

  it("lists one student's work with their own status, and the Class page", async () => {
    const s = seed();
    s['quiz_sessions/q-ended'] = session({ status: 'ended' });
    s[`class_pages/${C}/teachers/${T}`] = {
      teacherName: 'Ms. Lee',
      agenda: { fileId: 'deck-1', title: 'Agenda' },
      pinnedLinks: [],
      secret: 'never sent',
    };
    const { db } = makeStubFirestore(withAssignments(s));
    const { classes } = await buildCaseloadStudent(
      db as unknown as Firestore,
      STAFF,
      's1',
      studentDeps
    );
    expect(classes).toHaveLength(1);
    const work = new Map(classes[0].work.map((w) => [w.sessionId, w]));
    expect([...work.keys()].sort()).toEqual(['q-class', 'q-ended']);
    expect(work.get('q-class')).toMatchObject({
      status: 'done',
      closed: false,
      submittedAt: NOW - 500,
    });
    expect(work.get('q-ended')).toMatchObject({
      status: 'notStarted',
      closed: true,
    });
    expect(classes[0].classPage).toEqual({
      teacherName: 'Ms. Lee',
      agenda: { fileId: 'deck-1', title: 'Agenda' },
      pinnedLinks: [],
    });
    expect(JSON.stringify(classes)).not.toContain(uid('s3'));
  });

  it('reads the Class page a lakeview teacher shared, stored with its district', async () => {
    const staff = 'para@lakeview.org';
    const s = Object.fromEntries([
      grant('s1', { staffEmail: staff }),
      [`users/${T}/rosters/${R}`, { name: 'Period 3 Math' }],
      ['organizations/lakeview/domains/d1', LAKEVIEW_DOMAIN],
      [`class_pages/${C}/teachers/${T}`, { teacherName: 'Raw copy' }],
      [
        `class_pages/lakeview:${C}/teachers/${T}`,
        { teacherName: 'Ms. Lee', agenda: null, pinnedLinks: [] },
      ],
    ]);
    const { db } = makeStubFirestore(s);
    const { classes } = await buildCaseloadStudent(
      db as unknown as Firestore,
      staff,
      's1',
      studentDeps
    );
    expect(classes[0].classPage?.teacherName).toBe('Ms. Lee');
  });

  it('refuses a student the caller is not attached to', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    for (const sid of ['s3', 's5', 'nobody'])
      await expect(
        buildCaseloadStudent(
          db as unknown as Firestore,
          STAFF,
          sid,
          studentDeps
        )
      ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      buildCaseloadStudent(db as unknown as Firestore, STAFF, 's1', {
        ...studentDeps,
        classLive: () => Promise.resolve(false),
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });
});

describe('buildCaseloadWork', () => {
  const input = {
    teacherUid: T,
    rosterId: R,
    kind: 'quiz' as const,
    sessionId: 'q-class',
  };

  it('returns rows for attached students only, never a classmate', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const res = await buildCaseloadWork(
      db as unknown as Firestore,
      STAFF,
      input,
      workDeps
    );
    expect(res.rows.map((r) => r.sourcedId).sort()).toEqual(['s1', 's2']);
    expect(res.rows.find((r) => r.sourcedId === 's1')?.status).toBe('done');
    expect(res.rows.find((r) => r.sourcedId === 's2')?.status).toBe(
      'notStarted'
    );
    expect(JSON.stringify(res)).not.toContain(uid('s3'));
    expect(res.answersShown).toBe(false);
    expect(res.questions).toBeNull();
    expect(res.rows.every((r) => r.response === null)).toBe(true);
  });

  it('shows answers and the key once every attached student submitted, without the PIN', async () => {
    const s = seed();
    s['quiz_sessions/q-class/responses/r2'] = {
      studentUid: uid('s2'),
      status: 'completed',
      pin: '123456',
      inputSignals: { pasted: 3 },
      answers: [],
      submittedAt: NOW - 100,
    };
    const { db } = makeStubFirestore(withAssignments(s));
    const res = await buildCaseloadWork(
      db as unknown as Firestore,
      STAFF,
      input,
      workDeps
    );
    expect(res.answersShown).toBe(true);
    expect(res.questions).toHaveLength(1);
    const r2 = res.rows.find((r) => r.sourcedId === 's2')?.response;
    expect(r2?.studentUid).toBe(uid('s2'));
    expect(r2).not.toHaveProperty('pin');
    expect(r2).not.toHaveProperty('inputSignals');
    const again = await buildCaseloadWork(
      db as unknown as Firestore,
      STAFF,
      { ...input, skipQuestions: true },
      workDeps
    );
    expect(again.questions).toBeNull();
  });

  it("refuses last year's work and a Class the teacher no longer has", async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    await expect(
      buildCaseloadWork(
        db as unknown as Firestore,
        STAFF,
        { ...input, sessionId: 'q-old' },
        workDeps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      buildCaseloadWork(db as unknown as Firestore, STAFF, input, {
        ...workDeps,
        classLive: () => Promise.resolve(false),
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const { classes } = await buildCaseload(db as unknown as Firestore, STAFF, {
      ...deps,
      classLive: () => Promise.resolve(false),
    });
    expect(classes).toEqual([]);
  });

  it('drops a student ClassLink no longer enrolls in the Class', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const stillIn = (g: { studentSourcedId: string }) =>
      Promise.resolve(g.studentSourcedId !== 's1');
    const { classes } = await buildCaseload(db as unknown as Firestore, STAFF, {
      ...deps,
      classLive: stillIn,
    });
    const ids = classes.flatMap((c) => c.students.map((s) => s.sourcedId));
    expect(ids).not.toContain('s1');
    expect(ids.length).toBeGreaterThan(0);
    const work = await buildCaseloadWork(
      db as unknown as Firestore,
      STAFF,
      input,
      { ...workDeps, classLive: stillIn }
    );
    expect(work.rows.map((r) => r.sourcedId)).toEqual(['s2']);
  });

  it('shows only the students a piece of work was given to', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const res = await buildCaseloadWork(
      db as unknown as Firestore,
      STAFF,
      { ...input, kind: 'video-activity', sessionId: 'va-1' },
      workDeps
    );
    expect(res.rows.map((r) => r.sourcedId)).toEqual(['s2']);
    expect(res.rows[0]).toMatchObject({
      status: 'inProgress',
      answered: 2,
      response: null,
    });
    expect(res.questions).toBeNull();
  });

  it.each([
    ['another class of the same teacher', { sessionId: 'q-other-class' }],
    ['another teacher', { sessionId: 'q-other-teacher' }],
    ['a roster with no grant', { rosterId: 'roster-9' }],
    [
      'a teacher with no grant',
      { teacherUid: 'teacher-2', sessionId: 'q-other-teacher' },
    ],
    ['a missing session', { sessionId: 'nope' }],
  ])('refuses %s', async (_label, over) => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    await expect(
      buildCaseloadWork(
        db as unknown as Firestore,
        STAFF,
        { ...input, ...over },
        workDeps
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('gives a second staff member only their own student', async () => {
    const { db } = makeStubFirestore(withAssignments(seed()));
    const res = await buildCaseloadWork(
      db as unknown as Firestore,
      'other@orono.k12.mn.us',
      input,
      workDeps
    );
    expect(res.rows.map((r) => r.sourcedId)).toEqual(['s5']);
  });
});

describe('assignedInClass', () => {
  const g = { teacherUid: T, classlinkClassId: C, rosterId: R };
  it('ignores a pointer another teacher wrote', () => {
    expect(
      assignedInClass(
        'quiz',
        'x',
        { individualTargeting: true },
        { sessionId: 'x', teacherUid: 'teacher-2', classId: C },
        g
      )
    ).toBe(false);
  });
  it('keeps a narrowed class to its pointer students', () => {
    const s = { classIds: [C], studentTargetClassIds: [C] };
    expect(assignedInClass('quiz', 'x', s, undefined, g)).toBe(false);
    expect(
      assignedInClass(
        'quiz',
        'x',
        s,
        { sessionId: 'x', teacherUid: T, classId: C },
        g
      )
    ).toBe(true);
  });
  it('lets the class channel decide when the pointer came from another class', () => {
    const p = { sessionId: 'x', teacherUid: T, classId: 'class-9' };
    expect(assignedInClass('quiz', 'x', { classIds: [C] }, p, g)).toBe(true);
  });
  it('does not count a pointer from another class', () => {
    expect(
      assignedInClass(
        'quiz',
        'x',
        { individualTargeting: true },
        { sessionId: 'x', teacherUid: T, classId: 'class-9' },
        g
      )
    ).toBe(false);
  });
});

describe('a district-qualified class id', () => {
  const g = { teacherUid: T, classlinkClassId: C, rosterId: R };
  const q = `lakeview:${C}`;

  it('targets the same Class as its raw id', () => {
    for (const s of [
      { classIds: [q] },
      { classId: q },
      { periodAccess: { [q]: {} } },
    ]) {
      expect(sessionTargetsClass(s, C, 'other-roster', 'lakeview')).toBe(true);
      expect(assignedInClass('quiz', 'x', s, undefined, g, 'lakeview')).toBe(
        true
      );
    }
  });

  it('matches a pointer and a narrowed class by their raw id', () => {
    const s = { classIds: [q], studentTargetClassIds: [q] };
    expect(assignedInClass('quiz', 'x', s, undefined, g, 'lakeview')).toBe(
      false
    );
    expect(
      assignedInClass(
        'quiz',
        'x',
        { individualTargeting: true },
        { sessionId: 'x', teacherUid: T, classId: q },
        g,
        'lakeview'
      )
    ).toBe(true);
  });

  it('never matches another district or an unresolved org', () => {
    const s = { classIds: [`other:${C}`], periodAccess: { [q]: {} } };
    expect(sessionTargetsClass(s, C, 'other-roster', 'other-org')).toBe(false);
    expect(sessionTargetsClass({ classIds: [q] }, C, 'other-roster')).toBe(
      false
    );
  });

  it('reads the due date by the raw id and keeps Orono ids exact', () => {
    expect(
      dueAtForClass({ dueAtByClassId: { [q]: 5 }, dueAt: 9 }, C, 'lakeview')
    ).toBe(5);
    expect(dueAtForClass({ dueAtByClassId: { [q]: 5 }, dueAt: 9 }, C)).toBe(9);
    expect(dueAtForClass({ dueAtByClassId: { [C]: 4 }, dueAt: 9 }, C)).toBe(4);
    expect(sessionTargetsClass({ classIds: [C] }, C, 'other-roster')).toBe(
      true
    );
  });
});

describe('parseWorkInput', () => {
  it('rejects ids with a slash and unknown kinds', () => {
    expect(() =>
      parseWorkInput({
        teacherUid: 'a/b',
        rosterId: R,
        kind: 'quiz',
        sessionId: 'x',
      })
    ).toThrow();
    expect(() =>
      parseWorkInput({
        teacherUid: T,
        rosterId: R,
        kind: 'activity-wall',
        sessionId: 'x',
      })
    ).toThrow();
  });
});

describe('attempt counts for the Courses tab', () => {
  it('reads each kind’s cap the way its join does', async () => {
    const { attemptLimitOf } = await import('./caseload');
    expect(
      attemptLimitOf('quiz', { sessionMode: 'student', attemptLimit: 3 })
    ).toBe(3);
    expect(attemptLimitOf('quiz', { sessionMode: 'student' })).toBeNull();
    expect(
      attemptLimitOf('quiz', { sessionMode: 'teacher', attemptLimit: 3 })
    ).toBeUndefined();
    expect(
      attemptLimitOf('video-activity', { sessionOptions: { attemptLimit: 2 } })
    ).toBe(2);
    expect(attemptLimitOf('flashcards', { kind: 'check' })).toBe(1);
    expect(attemptLimitOf('flashcards', { kind: 'study' })).toBeUndefined();
    expect(attemptLimitOf('writing', {})).toBeUndefined();
  });

  it('counts attempts used, including blank retakes', async () => {
    const { attemptsUsedOf } = await import('./caseload');
    expect(
      attemptsUsedOf('quiz', {
        status: 'completed',
        completedAttempts: 1,
        discardedAttempts: 1,
      })
    ).toEqual({ attemptsUsed: 2 });
    expect(attemptsUsedOf('flashcards', { forcedSubmit: 'tab' })).toEqual({
      attemptsUsed: 1,
      retakeBlocked: true,
    });
  });
});

describe('questionOrderOf', () => {
  it('sends ids and stimuli only, and shuffles only student-paced shuffled quizzes', async () => {
    const { questionOrderOf } = await import('./caseload');
    const order = questionOrderOf({
      sessionMode: 'student',
      shuffleQuestions: true,
      sections: [{ id: 's1', questionIds: ['a'] }],
      publicQuestions: [
        { id: 'a', text: 'A', choices: ['x'], stimulusIds: ['p1'] },
        { id: 'b', modifiedLevel2: { text: 'B2', stimulusIds: ['p2'] } },
        { text: 'no id' },
      ],
    });
    expect(order).toEqual({
      questions: [
        { id: 'a', stimulusIds: ['p1'] },
        { id: 'b', modifiedLevel2: { stimulusIds: ['p2'] } },
      ],
      shuffle: true,
      sections: [{ id: 's1', questionIds: ['a'] }],
    });
    expect(
      questionOrderOf({ sessionMode: 'teacher', shuffleQuestions: true })
        .shuffle
    ).toBe(false);
    expect(questionOrderOf({ sessionMode: 'student' }).shuffle).toBe(false);
  });
});

describe('studentSessionView', () => {
  it("keeps only this student's entries in per-student maps", () => {
    const view = studentSessionView(
      {
        status: 'active',
        createdAt: { toMillis: () => 42 },
        studentAccess: { me: 100, other: 200 },
        absentUntil: { other: 300 },
        pausedStudents: { me: 400, other: 500 },
        studentOwnTimes: { me: { openAt: 600 }, other: { openAt: 700 } },
        ownTimesTaken: { me: 800, other: 900 },
        sessionOptions: { seconds: 5 },
      },
      'me'
    );
    expect(view).toEqual({
      status: 'active',
      createdAt: 42,
      studentAccess: { [CASELOAD_STUDENT_KEY]: 100 },
      pausedStudents: { [CASELOAD_STUDENT_KEY]: 400 },
      studentOwnTimes: { [CASELOAD_STUDENT_KEY]: { openAt: 600 } },
      ownTimesTaken: { [CASELOAD_STUDENT_KEY]: 800 },
    });
  });

  it('omits teacherUid and keeps only the option keys the page reads', () => {
    const view = studentSessionView(
      {
        teacherUid: 't1',
        sessionOptions: {
          attemptLimit: 3,
          tabWarningsEnabled: false,
          answerKey: 'x',
          seconds: 5,
        },
        rules: {
          attemptLimit: 2,
          shuffle: true,
          sessionOptions: { requireSchoolProfile: true, secret: 1 },
        },
      },
      'me'
    );
    expect(view).toEqual({
      sessionOptions: { attemptLimit: 3, tabWarningsEnabled: false },
      rules: {
        attemptLimit: 2,
        sessionOptions: { requireSchoolProfile: true },
      },
    });
    expect(studentSessionView({ rules: { shuffle: true } }, 'me')).toEqual({
      rules: {},
    });
  });

  it('drops excluded pointers and keeps only date fields', () => {
    expect(pointerView({ excluded: true, dueAt: 1 })).toBeNull();
    expect(
      pointerView({ classId: 'c1', dueAt: 5, studentUid: 'x', teacherUid: 't' })
    ).toEqual({ classId: 'c1', dueAt: 5 });
  });
});

describe('SESSION_FIELDS', () => {
  it('reads every per-student field the caseload page shows', () => {
    expect(SESSION_FIELDS).toEqual(
      expect.arrayContaining(['studentLetIn', 'pausedStudents', 'absentUntil'])
    );
  });
});
