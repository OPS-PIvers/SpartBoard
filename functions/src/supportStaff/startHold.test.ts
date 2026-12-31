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
vi.mock('firebase-functions', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../functionsInit', () => ({}));
const { getUser } = vi.hoisted(() => ({
  getUser: vi.fn(() =>
    Promise.resolve({ email: 'teacher@lakeview.org', emailVerified: true })
  ),
}));
vi.mock('../firebaseAdmin', () => ({
  firestore: () => ({}),
  auth: () => ({ getUser }),
}));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import { handleRunAction, handleRunLive, type RunDeps } from './run';
import {
  handleCheckStartHold,
  handleSetStartHold,
  handleTeacherStart,
  type StartHoldDeps,
} from './startHold';
import { applyPatch, readAccommodationsDoc } from './accommodations';
import {
  SUPPORT_STAFF_RUN_FEATURE_ID,
  schoolYearOf,
  supportAccommodationsId,
  supportStaffGrantId,
} from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const YEAR = schoolYearOf(NOW);
const STAFF = 'para@orono.k12.mn.us';
const T = 'teacher-1';
const R = 'roster-1';
const C = 'class-1';
const uid = (sid: string) => `uid-${sid}`;
const staff = { uid: 'staff-uid', email: STAFF };
const teacher = { uid: T, email: 'teacher@orono.k12.mn.us' };
const HOLD = `support_start_holds/${uid('s1')}`;
const SET = `support_accommodations/${supportAccommodationsId('s1', C)}`;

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
    addedByEmail: teacher.email,
    addedAt: NOW - 86_400_000,
    schoolYear: YEAR,
    ...over,
  },
];

const held = (over: StubData = {}): [string, StubData] => [
  HOLD,
  {
    studentSourcedId: 's1',
    classes: { [C]: true },
    started: {},
    updatedAt: NOW - 1000,
    schoolYear: YEAR,
    ...over,
  },
];

const marked: [string, StubData] = [
  SET,
  {
    studentSourcedId: 's1',
    classlinkClassId: C,
    override: {},
    cleared: [],
    changes: {},
    carriedIn: false,
    startHold: true,
    updatedAt: NOW - 1000,
    schoolYear: YEAR,
  },
];

function seed(extra: [string, StubData][] = []): Record<string, StubData> {
  return Object.fromEntries([
    grant('s1'),
    grant('s2', { staffEmail: 'other@orono.k12.mn.us' }),
    [`users/${T}/rosters/${R}`, { name: 'Math 7' }],
    [
      'quiz_sessions/q1',
      {
        teacherUid: T,
        quizTitle: 'Fractions check',
        classIds: [C],
        rosterIds: [R],
        createdAt: NOW - 3_600_000,
        status: 'active',
        sessionMode: 'student',
      },
    ],
    ...extra,
  ]);
}

const deps = (over: Partial<StartHoldDeps> = {}): StartHoldDeps => ({
  now: NOW,
  isLive: () => Promise.resolve(true),
  studentUid: uid,
  featureOn: () => Promise.resolve(true),
  ...over,
});
const runDeps = (over: Partial<RunDeps> = {}): RunDeps => ({
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: uid,
  featureOn: () => Promise.resolve(true),
  timeMultiplier: () => Promise.resolve(undefined),
  ...over,
});

type Stub = ReturnType<typeof makeStubFirestore>;
const fdb = (stub: Stub) => stub.db as unknown as Firestore;
const logs = (stub: Stub) =>
  [...stub.store.entries()]
    .filter(([p]) => p.startsWith('support_staff_log/'))
    .map(([, d]) => d);
const mark = (sid: string, on: boolean, teacherUid: string | null = T) => ({
  studentSourcedId: sid,
  classlinkClassId: C,
  teacherUid,
  on,
});
const quiz = (sid: string) => ({
  teacherUid: T,
  rosterId: R,
  kind: 'quiz',
  sessionId: 'q1',
  studentSourcedId: sid,
});
const start = (stub: Stub, sid: string, d = runDeps(), who = STAFF) =>
  handleRunAction(
    fdb(stub),
    { uid: 'staff-uid', email: who, name: 'Pat Para' },
    quiz(sid),
    'start',
    d
  );

describe('the mark', () => {
  it('attached staff switch it on, with ids only', async () => {
    const stub = makeStubFirestore(seed());
    await handleSetStartHold(fdb(stub), staff, mark('s1', true), deps());
    expect(stub.store.get(SET)).toMatchObject({ startHold: true });
    expect(stub.store.get(HOLD)).toEqual({
      studentSourcedId: 's1',
      classes: { [C]: true },
      started: {},
      updatedAt: NOW,
      schoolYear: YEAR,
    });
    expect(logs(stub)).toEqual([
      expect.objectContaining({
        action: 'start-hold-changed',
        actorEmail: STAFF,
        studentSourcedId: 's1',
        classlinkClassId: C,
        detail: { on: true },
      }),
    ]);
  });

  it('the teacher switches it on and off in their own Class', async () => {
    const stub = makeStubFirestore(seed());
    await handleSetStartHold(
      fdb(stub),
      teacher,
      mark('s1', true, null),
      deps()
    );
    expect(stub.store.get(HOLD)).toMatchObject({ classes: { [C]: true } });
    await handleSetStartHold(
      fdb(stub),
      teacher,
      mark('s1', false, null),
      deps()
    );
    expect(stub.store.get(HOLD)).toMatchObject({ classes: {} });
    expect(stub.store.get(SET)).toMatchObject({ startHold: false });
  });

  it('refuses a caller with no grant and a grant for another student', async () => {
    const stub = makeStubFirestore(seed());
    await expect(
      handleSetStartHold(
        fdb(stub),
        { uid: 'x', email: 'nobody@orono.k12.mn.us' },
        mark('s1', true),
        deps()
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      handleSetStartHold(fdb(stub), staff, mark('s2', true), deps())
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
  });

  it('needs the run flag to switch on, and only the first flag to switch off', async () => {
    const stub = makeStubFirestore(seed([held(), marked]));
    const runOff = deps({
      featureOn: (id) => Promise.resolve(id !== SUPPORT_STAFF_RUN_FEATURE_ID),
    });
    await expect(
      handleSetStartHold(fdb(stub), staff, mark('s1', true), runOff)
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await handleSetStartHold(fdb(stub), staff, mark('s1', false), runOff);
    expect(stub.store.get(HOLD)).toMatchObject({ classes: {} });
  });

  it('a settings save keeps the mark', () => {
    const prev = readAccommodationsDoc(marked[1]);
    const { next } = applyPatch(
      prev,
      { studentSourcedId: 's1', classlinkClassId: C },
      { set: { readAloud: true }, clear: [] },
      STAFF,
      NOW
    );
    expect(next.startHold).toBe(true);
  });
});

describe('Start by Support staff', () => {
  it('shows the student as waiting, then records the Start once', async () => {
    const stub = makeStubFirestore(seed([held()]));
    const live = () =>
      handleRunLive(fdb(stub), { ...staff, name: 'Pat Para' }, quiz('s1'), {
        ...runDeps(),
        quizQuestions: () => Promise.resolve([]),
        scorer: () => Promise.resolve(null),
      });
    expect((await live()).waitingForStart).toBe(true);
    await start(stub, 's1');
    expect(stub.store.get(HOLD)).toMatchObject({ started: { q1: NOW } });
    expect((await live()).waitingForStart).toBe(false);
    expect(logs(stub)).toEqual([
      expect.objectContaining({
        action: 'run-start',
        actorEmail: STAFF,
        studentSourcedId: 's1',
        detail: { kind: 'quiz', sessionId: 'q1' },
      }),
    ]);
    await expect(start(stub, 's1')).rejects.toMatchObject({
      details: { reason: 'no-change' },
    });
  });

  it('refuses a student who is not held', async () => {
    const stub = makeStubFirestore(seed());
    await expect(start(stub, 's1')).rejects.toMatchObject({
      details: { reason: 'not-held' },
    });
  });

  it('refuses no grant, another student, the flag off and an ended quiz', async () => {
    const stub = makeStubFirestore(seed([held()]));
    await expect(
      start(stub, 's1', runDeps(), 'nobody@orono.k12.mn.us')
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(start(stub, 's2')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      start(
        stub,
        's1',
        runDeps({
          featureOn: (id) =>
            Promise.resolve(id !== SUPPORT_STAFF_RUN_FEATURE_ID),
        })
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
    const ended = makeStubFirestore({
      ...seed([held()]),
      'quiz_sessions/q1': {
        teacherUid: T,
        classIds: [C],
        rosterIds: [R],
        createdAt: NOW - 3_600_000,
        status: 'ended',
      },
    });
    await expect(start(ended, 's1')).rejects.toMatchObject({
      details: { reason: 'ended' },
    });
  });
});

describe('Start by the teacher', () => {
  const input = { sessionId: 'q1', studentUid: uid('s1') };

  it('the owner starts a held student and it is logged', async () => {
    const stub = makeStubFirestore(seed([held()]));
    await handleTeacherStart(fdb(stub), teacher, input, deps());
    expect(stub.store.get(HOLD)).toMatchObject({ started: { q1: NOW } });
    expect(logs(stub)).toEqual([
      expect.objectContaining({
        action: 'run-start',
        actorEmail: teacher.email,
        staffEmail: null,
        teacherUid: T,
        classlinkClassId: C,
        studentSourcedId: 's1',
      }),
    ]);
  });

  it('refuses another teacher', async () => {
    const stub = makeStubFirestore(seed([held()]));
    await expect(
      handleTeacherStart(
        fdb(stub),
        { uid: 'teacher-2', email: 'other.teacher@orono.k12.mn.us' },
        input,
        deps()
      )
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(stub.writes).toEqual([]);
  });
});

describe("the student's own check", () => {
  const check = (stub: Stub) =>
    handleCheckStartHold(fdb(stub), uid('s1'), { sessionId: 'q1' }, NOW);

  it('a marked, supported student waits', async () => {
    const stub = makeStubFirestore(seed([held(), marked]));
    expect(await check(stub)).toEqual({ waiting: true, released: false });
    expect(stub.writes).toEqual([]);
  });

  it('a started student and a student with no hold do not wait', async () => {
    expect(
      await check(
        makeStubFirestore(seed([held({ started: { q1: 1 } }), marked]))
      )
    ).toEqual({ waiting: false, released: false });
    expect(await check(makeStubFirestore(seed()))).toEqual({
      waiting: false,
      released: false,
    });
  });

  it('drops a hold once no Support staff is attached in that Class', async () => {
    const data = seed([held(), marked]);
    delete data[grant('s1')[0]];
    const stub = makeStubFirestore(data);
    expect(await check(stub)).toEqual({ waiting: false, released: true });
    expect(stub.store.get(HOLD)).toMatchObject({ classes: {} });
  });

  it('drops a hold whose mark is gone', async () => {
    const stub = makeStubFirestore(seed([held()]));
    expect(await check(stub)).toEqual({ waiting: false, released: true });
    expect(stub.store.get(HOLD)).toMatchObject({ classes: {} });
  });

  it('deletes a hold from an earlier school year', async () => {
    const stub = makeStubFirestore(
      seed([held({ schoolYear: 'old-year' }), marked])
    );
    expect(await check(stub)).toEqual({ waiting: false, released: true });
    expect(stub.store.has(HOLD)).toBe(false);
  });

  it("starts this quiz when its teacher can't see Start", async () => {
    const stub = makeStubFirestore(seed([held(), marked]));
    expect(
      await handleCheckStartHold(
        fdb(stub),
        uid('s1'),
        { sessionId: 'q1' },
        NOW,
        () => Promise.resolve(false)
      )
    ).toEqual({ waiting: false, released: true });
    expect(stub.store.get(HOLD)).toMatchObject({
      classes: { [C]: true },
      started: { q1: NOW },
    });
  });
});

describe('a district-qualified class id', () => {
  const LAKEVIEW_DOMAIN: [string, StubData] = [
    'organizations/lakeview/domains/d1',
    { domain: '@lakeview.org', status: 'verified' },
  ];
  const qualifiedSeed = (
    classId: string,
    extra: [string, StubData][] = []
  ) => ({
    ...seed([LAKEVIEW_DOMAIN, ...extra]),
    'quiz_sessions/q1': {
      teacherUid: T,
      quizTitle: 'Fractions check',
      classIds: [classId],
      rosterIds: [R],
      createdAt: NOW - 3_600_000,
      status: 'active',
      sessionMode: 'student',
    },
  });
  const live = (stub: Stub) =>
    handleRunLive(fdb(stub), { ...staff, name: 'Pat Para' }, quiz('s1'), {
      ...runDeps(),
      quizQuestions: () => Promise.resolve([]),
      scorer: () => Promise.resolve(null),
    });

  it('holds and starts a student the same as its raw id', async () => {
    const stub = makeStubFirestore(qualifiedSeed(`lakeview:${C}`, [held()]));
    expect((await live(stub)).waitingForStart).toBe(true);
    await start(stub, 's1');
    expect(stub.store.get(HOLD)).toMatchObject({ started: { q1: NOW } });
    expect(logs(stub)).toEqual([
      expect.objectContaining({ action: 'run-start', classlinkClassId: C }),
    ]);
  });

  it('lets the teacher start a held student', async () => {
    const stub = makeStubFirestore(qualifiedSeed(`lakeview:${C}`, [held()]));
    await handleTeacherStart(
      fdb(stub),
      teacher,
      { sessionId: 'q1', studentUid: uid('s1') },
      deps()
    );
    expect(stub.store.get(HOLD)).toMatchObject({ started: { q1: NOW } });
  });

  it('keeps the student waiting on their own check', async () => {
    const stub = makeStubFirestore(
      qualifiedSeed(`lakeview:${C}`, [held(), marked])
    );
    expect(
      await handleCheckStartHold(fdb(stub), uid('s1'), { sessionId: 'q1' }, NOW)
    ).toEqual({ waiting: true, released: false });
  });

  it('never matches another district prefix', async () => {
    const stub = makeStubFirestore(qualifiedSeed(`other:${C}`, [held()]));
    await expect(start(stub, 's1')).rejects.toMatchObject({
      details: { reason: 'not-held' },
    });
    expect(
      await handleCheckStartHold(fdb(stub), uid('s1'), { sessionId: 'q1' }, NOW)
    ).toEqual({ waiting: false, released: false });
  });

  it('looks nothing up for a raw Orono id', async () => {
    getUser.mockClear();
    const stub = makeStubFirestore(seed([held(), marked]));
    expect((await live(stub)).waitingForStart).toBe(true);
    expect(
      await handleCheckStartHold(fdb(stub), uid('s1'), { sessionId: 'q1' }, NOW)
    ).toEqual({ waiting: true, released: false });
    expect(getUser).not.toHaveBeenCalled();
  });
});
