import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
  increment,
  serverTimestamp,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid';
const STUDENT_UID = 'student-uid';
const OTHER_UID = 'other-student-uid';
const ANON_UID = 'anon-uid';
const CLASS_A = 'class-A';
const CLASS_B = 'class-B';
const LOCAL_KEY = 'roster:local-1';
const ANON_KEY = 'pin-p5-1234';

const PAST = 1_000_000_000_000;
const FUTURE = 4_000_000_000_000;

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@example.org',
      email_verified: true,
    })
    .firestore();

const asStudent = (uid = STUDENT_UID, classIds = [CLASS_A]) =>
  testEnv
    .authenticatedContext(uid, {
      email: '',
      studentRole: true,
      classIds,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asAnon = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

type Period = {
  state: 'closed' | 'open' | 'paused';
  openAt: number | null;
  closeAt: number | null;
  label: string;
  verified: boolean;
  pausedAt: number;
};

const period = (over: Partial<Period> = {}) => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
  ...over,
});

async function seedSession(
  id: string,
  extra: Record<string, unknown> = {}
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `quiz_sessions/${id}`), {
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [CLASS_A, CLASS_B],
      classId: CLASS_A,
      ...extra,
    });
  });
}

async function seedResponse(
  sessionId: string,
  key: string,
  data: Record<string, unknown>
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore(), `quiz_sessions/${sessionId}/responses/${key}`),
      {
        joinedAt: 1000,
        score: null,
        answers: [],
        status: 'joined',
        completedAttempts: 0,
        tabSwitchWarnings: 0,
        ...data,
      }
    );
  });
}

async function seedSeat(
  sessionId: string,
  uid: string,
  responseKey: string
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(
      doc(ctx.firestore(), `quiz_sessions/${sessionId}/seats/${uid}`),
      {
        responseKey,
      }
    );
  });
}

const joinDoc = (uid: string, extra: Record<string, unknown> = {}) => ({
  studentUid: uid,
  joinedAt: 1000,
  score: null,
  answers: [],
  status: 'joined',
  submittedAt: null,
  completedAttempts: 0,
  preSyncVersion: 0,
  ...extra,
});

const answer = {
  questionId: 'q1',
  answer: 'A',
  answeredAt: 1,
  status: 'draft',
};

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('global pause (every session)', () => {
  const S = 'legacy';
  const resp = () =>
    doc(asStudent(), `quiz_sessions/${S}/responses/${STUDENT_UID}`);

  beforeEach(async () => {
    await seedSession(S, { status: 'paused' });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'in-progress',
    });
  });

  it('refuses an answer write while paused', async () => {
    await assertFails(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
  });

  it('refuses finishing while paused', async () => {
    const finish = () => ({
      status: 'completed',
      submittedAt: Date.now(),
      completedAttempts: increment(1),
    });
    await assertFails(updateDoc(resp(), finish()));
    await assertFails(updateDoc(resp(), { status: 'completed' }));
    await seedSession(S, { status: 'active' });
    await assertSucceeds(updateDoc(resp(), finish()));
  });

  it('still takes tab, hand and period writes while paused', async () => {
    await assertSucceeds(
      updateDoc(resp(), { tabSwitchWarnings: increment(1) })
    );
    await assertSucceeds(updateDoc(resp(), { classPeriod: 'P1' }));
  });

  it('keeps a submitted attempt while paused, and lets it start again after', async () => {
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'completed',
      completedAttempts: 1,
      answers: [answer],
    });
    const retake = { answers: [], status: 'joined', submittedAt: null };
    await assertFails(updateDoc(resp(), retake));
    await assertFails(updateDoc(resp(), { status: 'joined' }));
    await seedSession(S, { status: 'active' });
    await assertSucceeds(updateDoc(resp(), retake));
  });

  it('still resumes an unlocked attempt while paused', async () => {
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'completed',
      completedAttempts: 1,
      unlocked: true,
      answers: [answer],
    });
    await assertSucceeds(
      updateDoc(resp(), { status: 'in-progress', submittedAt: null })
    );
  });

  it('keeps an answer flush landing just after the pause', async () => {
    await seedSession(S, { status: 'paused', pausedAt: Date.now() - 2_000 });
    await assertSucceeds(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
    await seedSession(S, { status: 'paused', pausedAt: Date.now() - 60_000 });
    await assertFails(
      updateDoc(resp(), {
        answers: [answer, { ...answer, questionId: 'q2' }],
      })
    );
  });

  it('refuses finishing even inside the pause grace', async () => {
    const finish = () => ({
      status: 'completed',
      submittedAt: Date.now(),
      completedAttempts: increment(1),
    });
    await seedSession(S, { status: 'paused', pausedAt: Date.now() - 2_000 });
    await assertFails(updateDoc(resp(), finish()));
    await seedSession(S, { status: 'active' });
    await assertSucceeds(updateDoc(resp(), finish()));
  });

  it('takes answer writes once active again', async () => {
    await seedSession(S, { status: 'active' });
    await assertSucceeds(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
  });

  it('still joins while paused', async () => {
    await assertSucceeds(
      setDoc(
        doc(asStudent(OTHER_UID), `quiz_sessions/${S}/responses/${OTHER_UID}`),
        joinDoc(OTHER_UID)
      )
    );
  });
});

describe('a submitted attempt and its class', () => {
  const S = 'retake-class';
  const resp = () =>
    doc(asStudent(), `quiz_sessions/${S}/responses/${STUDENT_UID}`);
  const seed = (over: Partial<Period>, extra: Record<string, unknown> = {}) =>
    seedSession(S, { periodAccess: { [CLASS_A]: period(over) }, ...extra });
  const retake = {
    answers: [],
    status: 'joined',
    submittedAt: null,
    score: null,
  };

  beforeEach(() =>
    seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'completed',
      completedAttempts: 1,
      answers: [answer],
    })
  );

  it.each([
    ['closed', { state: 'closed' as const }],
    ['past its close time', { closeAt: PAST }],
    ['paused', { state: 'paused' as const }],
    ['paused a moment ago', { state: 'paused' as const, pausedAt: 0 }],
    ['not open yet', { openAt: FUTURE }],
  ])('is not cleared while the class is %s', async (label, over) => {
    await seed(
      label === 'paused a moment ago'
        ? { ...over, pausedAt: Date.now() - 2_000 }
        : over
    );
    await assertFails(updateDoc(resp(), retake));
  });

  it('starts a new attempt while the class is open', async () => {
    await seed({});
    await assertSucceeds(updateDoc(resp(), retake));
  });

  it('starts a new attempt on a Let in pass while the class is closed', async () => {
    await seed(
      { state: 'closed' },
      { studentAccess: { [STUDENT_UID]: Date.now() + 600_000 } }
    );
    await assertSucceeds(updateDoc(resp(), retake));
  });

  it('resumes an unlocked attempt while the class is closed', async () => {
    await seed({ state: 'closed' });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'completed',
      completedAttempts: 1,
      unlocked: true,
      answers: [answer],
    });
    await assertSucceeds(
      updateDoc(resp(), { status: 'in-progress', submittedAt: null })
    );
  });
});

describe('one student paused (supportRun.pausedAt)', () => {
  const S = 'one-paused';
  const resp = (uid = STUDENT_UID) =>
    doc(asStudent(uid), `quiz_sessions/${S}/responses/${uid}`);
  const seedPaused = (pausedAt: number | null) =>
    seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'in-progress',
      ...(pausedAt === null ? {} : { supportRun: { extraMs: 0, pausedAt } }),
    });

  beforeEach(async () => {
    await seedSession(S, { status: 'active' });
    await seedPaused(Date.now() - 60_000);
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      status: 'in-progress',
    });
  });

  it('refuses the paused student an answer write or finishing', async () => {
    await assertFails(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
    await assertFails(
      updateDoc(resp(), {
        status: 'completed',
        submittedAt: Date.now(),
        completedAttempts: increment(1),
      })
    );
  });

  it('keeps answering and finishing for a classmate who is not paused', async () => {
    await assertSucceeds(
      updateDoc(resp(OTHER_UID), { answers: [answer], status: 'in-progress' })
    );
    await assertSucceeds(
      updateDoc(resp(OTHER_UID), {
        status: 'completed',
        submittedAt: Date.now(),
        completedAttempts: increment(1),
      })
    );
  });

  it('still takes a raised hand while paused', async () => {
    await assertSucceeds(
      updateDoc(resp(), { handRaisedAt: serverTimestamp() })
    );
  });

  it('keeps an answer flush landing just after the pause', async () => {
    await seedPaused(Date.now() - 2_000);
    await assertSucceeds(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
  });

  it('still takes tab and hand writes while paused', async () => {
    await assertSucceeds(
      updateDoc(resp(), { tabSwitchWarnings: increment(1) })
    );
  });

  it('lets the paused student read their own response and the session', async () => {
    await assertSucceeds(getDoc(resp()));
    await assertSucceeds(getDoc(doc(asStudent(), `quiz_sessions/${S}`)));
  });

  it('refuses the student clearing their own pause', async () => {
    await assertFails(updateDoc(resp(), { supportRun: { extraMs: 0 } }));
  });

  it('lets the teacher pause, read and resume the student', async () => {
    await seedPaused(null);
    const teacherResp = doc(
      asTeacher(),
      `quiz_sessions/${S}/responses/${STUDENT_UID}`
    );
    await assertSucceeds(
      updateDoc(teacherResp, { supportRun: { extraMs: 0, pausedAt: 5 } })
    );
    await assertSucceeds(getDoc(teacherResp));
    await assertSucceeds(
      updateDoc(teacherResp, { supportRun: { extraMs: 10 } })
    );
  });

  it('refuses a classmate reading or pausing the student', async () => {
    const other = doc(
      asStudent(OTHER_UID),
      `quiz_sessions/${S}/responses/${STUDENT_UID}`
    );
    await assertFails(getDoc(other));
    await assertFails(updateDoc(other, { supportRun: { pausedAt: 5 } }));
  });

  it('takes answer writes once resumed', async () => {
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'in-progress',
      supportRun: { extraMs: 1000 },
    });
    await assertSucceeds(
      updateDoc(resp(), { answers: [answer], status: 'in-progress' })
    );
  });
});

describe('joining a session with no period access', () => {
  const S = 'no-pa-join';
  const respRef = (db: ReturnType<typeof asStudent>, key: string) =>
    doc(db, `quiz_sessions/${S}/responses/${key}`);

  beforeEach(async () => {
    await seedSession(S);
  });

  it('accepts a class from the caller claim', async () => {
    await assertSucceeds(
      setDoc(
        respRef(asStudent(), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: CLASS_A })
      )
    );
  });

  it('accepts no class on a multi-class session, as older clients send', async () => {
    await assertSucceeds(
      setDoc(respRef(asStudent(OTHER_UID), OTHER_UID), joinDoc(OTHER_UID))
    );
  });

  it('accepts no class on a single-class session', async () => {
    await seedSession(S, { classIds: [CLASS_A] });
    await assertSucceeds(
      setDoc(respRef(asStudent(OTHER_UID), OTHER_UID), joinDoc(OTHER_UID))
    );
  });

  it("refuses another section's class outside the caller claim", async () => {
    await assertFails(
      setDoc(
        respRef(asStudent(), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: CLASS_B })
      )
    );
  });
});

describe('joining a per-period session', () => {
  const S = 'pa-join';
  const respRef = (db: ReturnType<typeof asStudent>, key: string) =>
    doc(db, `quiz_sessions/${S}/responses/${key}`);

  beforeEach(async () => {
    await seedSession(S, {
      accessMode: 'assessment',
      periodAccess: {
        [CLASS_A]: period({ state: 'closed' }),
        [CLASS_B]: period({ label: 'P3' }),
      },
    });
  });

  it('lets a student check in to their closed period', async () => {
    await assertSucceeds(
      setDoc(
        respRef(asStudent(), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: CLASS_A })
      )
    );
  });

  it('refuses a join with no period', async () => {
    await assertFails(
      setDoc(respRef(asStudent(), STUDENT_UID), joinDoc(STUDENT_UID))
    );
  });

  it('refuses a period outside the caller claim', async () => {
    await assertFails(
      setDoc(
        respRef(asStudent(), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: CLASS_B })
      )
    );
  });

  it('refuses a period the session does not target', async () => {
    await assertFails(
      setDoc(
        respRef(asStudent(STUDENT_UID, [CLASS_A, 'class-Z']), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: 'class-Z' })
      )
    );
  });

  it('refuses answers carried in on the join', async () => {
    await assertFails(
      setDoc(
        respRef(asStudent(STUDENT_UID, [CLASS_B]), STUDENT_UID),
        joinDoc(STUDENT_UID, { classId: CLASS_B, answers: [answer] })
      )
    );
  });

  it('refuses the anonymous PIN key in assessment mode', async () => {
    await assertFails(
      setDoc(
        respRef(asAnon(), ANON_KEY),
        joinDoc(ANON_UID, { classId: CLASS_B, pin: '1234', classPeriod: 'P3' })
      )
    );
  });

  it('takes the anonymous PIN key in assignment mode', async () => {
    await seedSession(S, {
      accessMode: 'assignment',
      periodAccess: {
        [CLASS_A]: period(),
        [LOCAL_KEY]: period({ label: 'P5', verified: false }),
      },
    });
    await assertSucceeds(
      setDoc(
        respRef(asAnon(), ANON_KEY),
        joinDoc(ANON_UID, {
          classId: LOCAL_KEY,
          pin: '1234',
          classPeriod: 'P5',
        })
      )
    );
    await assertFails(
      setDoc(
        respRef(asAnon(), 'pin-p5-9999'),
        joinDoc(ANON_UID, { pin: '9999', classPeriod: 'P5' })
      )
    );
  });
});

describe('answer writes on a per-period session', () => {
  const S = 'pa-answers';
  const resp = () =>
    doc(asStudent(), `quiz_sessions/${S}/responses/${STUDENT_UID}`);
  const writeAnswer = () =>
    updateDoc(resp(), { answers: [answer], status: 'in-progress' });

  async function withPeriod(p: Partial<Period>, extra = {}): Promise<void> {
    await seedSession(S, {
      accessMode: 'assessment',
      periodAccess: { [CLASS_A]: period(p), [CLASS_B]: period() },
      ...extra,
    });
  }

  beforeEach(async () => {
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
  });

  it('takes answers while the period is open', async () => {
    await withPeriod({});
    await assertSucceeds(writeAnswer());
  });

  it('refuses answers while the period is closed or paused', async () => {
    await withPeriod({ state: 'closed' });
    await assertFails(writeAnswer());
    await withPeriod({ state: 'paused' });
    await assertFails(writeAnswer());
  });

  it('refuses answers when the session itself is paused', async () => {
    await withPeriod({}, { status: 'paused' });
    await assertFails(writeAnswer());
  });

  it('refuses answers before a scheduled open, outside the grace', async () => {
    await withPeriod({ openAt: FUTURE });
    await assertFails(writeAnswer());
  });

  it('takes answers just before openAt, inside the grace', async () => {
    await withPeriod({ openAt: Date.now() + 5_000 });
    await assertSucceeds(writeAnswer());
  });

  it('refuses answers after the period closes, outside the grace', async () => {
    await withPeriod({ openAt: PAST, closeAt: PAST });
    await assertFails(writeAnswer());
  });

  it('takes answers just after closeAt, inside the grace', async () => {
    await withPeriod({ closeAt: Date.now() - 5_000 });
    await assertSucceeds(writeAnswer());
  });

  it('keeps an answer flush landing just after the period is paused', async () => {
    await withPeriod({ state: 'paused', pausedAt: Date.now() - 2_000 });
    await assertSucceeds(writeAnswer());
  });

  it('still takes frozen-allowlist writes while closed', async () => {
    await withPeriod({ state: 'closed' });
    await assertSucceeds(
      updateDoc(resp(), { tabSwitchWarnings: increment(1) })
    );
    await assertSucceeds(updateDoc(resp(), { handRaisedAt: null }));
  });

  it('refuses finishing while closed', async () => {
    const finish = () => ({
      status: 'completed',
      submittedAt: Date.now(),
      completedAttempts: increment(1),
    });
    await withPeriod({ state: 'closed' });
    await assertFails(updateDoc(resp(), finish()));
    await withPeriod({ state: 'open' });
    await assertSucceeds(updateDoc(resp(), finish()));
  });

  it('honours an unexpired Let in now pass, and only that', async () => {
    await withPeriod(
      { state: 'closed' },
      { studentAccess: { [STUDENT_UID]: FUTURE } }
    );
    await assertSucceeds(writeAnswer());
    await withPeriod(
      { state: 'closed' },
      { studentAccess: { [STUDENT_UID]: PAST, [OTHER_UID]: FUTURE } }
    );
    await assertFails(
      updateDoc(resp(), { answers: [answer, { ...answer, questionId: 'q2' }] })
    );
  });

  it('refuses answers before a scheduled student time starts', async () => {
    await withPeriod(
      { state: 'paused' },
      {
        studentAccess: { [STUDENT_UID]: FUTURE + 1 },
        studentAccessFrom: { [STUDENT_UID]: FUTURE },
      }
    );
    await assertFails(writeAnswer());
    await withPeriod(
      { state: 'paused' },
      {
        studentAccess: { [STUDENT_UID]: FUTURE },
        studentAccessFrom: { [STUDENT_UID]: PAST },
      }
    );
    await assertSucceeds(writeAnswer());
  });

  it('never lets a student change their PIN or join time', async () => {
    await withPeriod({ state: 'open' });
    await assertFails(updateDoc(resp(), { pin: '1234' }));
    await assertFails(updateDoc(resp(), { joinedAt: 5 }));
    await assertFails(updateDoc(resp(), { joinedAt: deleteField() }));
    await assertSucceeds(updateDoc(resp(), { tabSwitchWarnings: 1 }));
  });

  it('refuses answers in an open class before the student own Opens', async () => {
    const own = (openAt: number) => ({
      studentOwnTimes: { [STUDENT_UID]: { openAt } },
    });
    await withPeriod({ state: 'open' }, own(FUTURE));
    await assertFails(writeAnswer());
    await withPeriod(
      { state: 'open' },
      { ...own(FUTURE), studentAccess: { [STUDENT_UID]: FUTURE } }
    );
    await assertSucceeds(writeAnswer());
    await withPeriod({ state: 'open' }, own(PAST));
    await assertSucceeds(writeAnswer());
    await withPeriod({ state: 'closed' }, own(PAST));
    await assertFails(
      updateDoc(resp(), { answers: [answer, { ...answer, questionId: 'q2' }] })
    );
  });

  it('pauses an Opens-only student with the class, not one with both times', async () => {
    const own = { studentOwnTimes: { [STUDENT_UID]: { openAt: PAST } } };
    await withPeriod({ state: 'paused' }, own);
    await assertFails(writeAnswer());
    await withPeriod(
      { state: 'paused' },
      {
        ...own,
        studentAccess: { [STUDENT_UID]: FUTURE },
        studentAccessFrom: { [STUDENT_UID]: PAST },
      }
    );
    await assertSucceeds(writeAnswer());
  });

  it('keeps a student with a later Closes working and submitting past their class close', async () => {
    const finish = () => ({
      status: 'completed',
      submittedAt: Date.now(),
      completedAttempts: increment(1),
    });
    const own = {
      studentOwnTimes: { [STUDENT_UID]: { withClass: true } },
      studentAccess: { [STUDENT_UID]: FUTURE },
      studentAccessFrom: { [STUDENT_UID]: PAST },
    };
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    const classmate = doc(
      asStudent(OTHER_UID),
      `quiz_sessions/${S}/responses/${OTHER_UID}`
    );
    await withPeriod({ closeAt: PAST }, own);
    await assertSucceeds(writeAnswer());
    await assertSucceeds(updateDoc(resp(), finish()));
    await assertFails(
      updateDoc(classmate, { answers: [answer], status: 'in-progress' })
    );
    await assertFails(updateDoc(classmate, finish()));
  });

  it('keeps a student with a later Closes out until their class opens', async () => {
    const own = {
      studentOwnTimes: { [STUDENT_UID]: { withClass: true } },
      studentAccess: { [STUDENT_UID]: FUTURE + 1 },
      studentAccessFrom: { [STUDENT_UID]: FUTURE },
    };
    await withPeriod({ openAt: FUTURE - 1, closeAt: FUTURE }, own);
    await assertFails(writeAnswer());
    await withPeriod({ closeAt: FUTURE }, own);
    await assertSucceeds(writeAnswer());
  });

  it('refuses answers on a response with no period', async () => {
    await withPeriod({});
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'in-progress',
    });
    await assertFails(writeAnswer());
  });
});

describe('content/questions', () => {
  const S = 'pa-content';
  const contentPath = `quiz_sessions/${S}/content/questions`;

  async function withPeriod(p: Partial<Period>, extra = {}): Promise<void> {
    await seedSession(S, {
      accessMode: 'assignment',
      periodAccess: {
        [CLASS_A]: period(p),
        [LOCAL_KEY]: period({ label: 'P5', verified: false, ...p }),
      },
      ...extra,
    });
  }

  beforeEach(async () => {
    await withPeriod({});
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contentPath), { publicQuestions: [] });
    });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
    });
  });

  it('lets the teacher read and write it', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), contentPath)));
    await assertSucceeds(
      setDoc(doc(asTeacher(), contentPath), { publicQuestions: [] })
    );
  });

  it('lets the teacher write it in the batch that creates the session', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      seedDistrictStaff(ctx.firestore(), ['teacher@example.org'])
    );
    const db = asTeacher();
    const batch = writeBatch(db);
    batch.set(doc(db, 'quiz_sessions/new-session'), {
      teacherUid: TEACHER_UID,
      status: 'waiting',
    });
    batch.set(doc(db, 'quiz_sessions/new-session/content/questions'), {
      publicQuestions: [],
    });
    await assertSucceeds(batch.commit());
  });

  it('never lets a student write it', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertFails(
      setDoc(doc(asStudent(), contentPath), { publicQuestions: [] })
    );
  });

  it('lets a seated student read it once their period is open', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('hides it from a seated student while their period is closed', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await withPeriod({ state: 'closed' });
    await assertFails(getDoc(doc(asStudent(), contentPath)));
    await withPeriod({ openAt: FUTURE });
    await assertFails(getDoc(doc(asStudent(), contentPath)));
  });

  it('hides it from a student paused alone, keeping a classmate and the 15 s flush', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await seedSeat(S, OTHER_UID, OTHER_UID);
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      classId: CLASS_A,
    });
    await withPeriod({}, { pausedStudents: { [STUDENT_UID]: PAST } });
    await assertFails(getDoc(doc(asStudent(), contentPath)));
    await assertSucceeds(getDoc(doc(asStudent(OTHER_UID), contentPath)));
    await withPeriod({}, { pausedStudents: { [STUDENT_UID]: Date.now() } });
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('hides it from a student with no seat', async () => {
    await assertFails(getDoc(doc(asStudent(), contentPath)));
  });

  it('shows it to any signed-in student once the quiz has ended', async () => {
    await withPeriod({ state: 'closed' }, { status: 'ended' });
    await assertSucceeds(getDoc(doc(asStudent(OTHER_UID), contentPath)));
  });

  it('shows it to a let-in student in a closed period', async () => {
    await withPeriod(
      { state: 'closed' },
      { studentAccess: { [STUDENT_UID]: FUTURE } }
    );
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('hides it from a student with a set time until that time starts', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await withPeriod(
      { state: 'paused' },
      {
        studentAccess: { [STUDENT_UID]: FUTURE + 1 },
        studentAccessFrom: { [STUDENT_UID]: FUTURE },
      }
    );
    await assertFails(getDoc(doc(asStudent(), contentPath)));
    await withPeriod(
      { state: 'paused' },
      {
        studentAccess: { [STUDENT_UID]: FUTURE },
        studentAccessFrom: { [STUDENT_UID]: PAST },
      }
    );
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('hides it in an open class until the student own Opens', async () => {
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    const later = { studentOwnTimes: { [STUDENT_UID]: { openAt: FUTURE } } };
    await withPeriod({ state: 'open' }, later);
    await assertFails(getDoc(doc(asStudent(), contentPath)));
    await withPeriod(
      { state: 'open' },
      { studentOwnTimes: { [OTHER_UID]: { openAt: FUTURE } } }
    );
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
    await withPeriod(
      { state: 'open' },
      { ...later, studentAccess: { [STUDENT_UID]: FUTURE } }
    );
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
    await assertFails(
      updateDoc(doc(asStudent(), `quiz_sessions/${S}`), {
        studentOwnTimes: {},
      })
    );
  });

  it('lets only the teacher set a time on the session', async () => {
    const time = {
      studentAccess: { [STUDENT_UID]: FUTURE + 1 },
      studentAccessFrom: { [STUDENT_UID]: FUTURE },
    };
    await assertSucceeds(
      updateDoc(doc(asTeacher(), `quiz_sessions/${S}`), time)
    );
    await assertSucceeds(getDoc(doc(asStudent(), `quiz_sessions/${S}`)));
    await assertFails(
      updateDoc(doc(asStudent(), `quiz_sessions/${S}`), {
        studentAccessFrom: { [STUDENT_UID]: PAST },
      })
    );
  });

  it('lets an anonymous joiner read it through their PIN-key seat', async () => {
    await seedResponse(S, ANON_KEY, {
      studentUid: ANON_UID,
      classId: LOCAL_KEY,
      pin: '1234',
    });
    await assertSucceeds(
      setDoc(doc(asAnon(), `quiz_sessions/${S}/seats/${ANON_UID}`), {
        responseKey: ANON_KEY,
      })
    );
    await assertSucceeds(getDoc(doc(asAnon(), contentPath)));
  });

  it('locks out the old device once a paper row release removes its seat', async () => {
    await seedResponse(S, ANON_KEY, {
      studentUid: ANON_UID,
      classId: LOCAL_KEY,
      pin: '1234',
      paperWrittenBatchId: 'batch-1',
    });
    await seedSeat(S, ANON_UID, ANON_KEY);
    await assertSucceeds(getDoc(doc(asAnon(), contentPath)));
    await testEnv.withSecurityRulesDisabled((ctx) =>
      updateDoc(
        doc(ctx.firestore(), `quiz_sessions/${S}/responses/${ANON_KEY}`),
        {
          studentUid: ANON_KEY,
        }
      )
    );
    await assertSucceeds(getDoc(doc(asAnon(), contentPath)));
    await testEnv.withSecurityRulesDisabled((ctx) =>
      deleteDoc(doc(ctx.firestore(), `quiz_sessions/${S}/seats/${ANON_UID}`))
    );
    await assertFails(getDoc(doc(asAnon(), contentPath)));
    await assertFails(
      setDoc(doc(asAnon(), `quiz_sessions/${S}/seats/${ANON_UID}`), {
        responseKey: ANON_KEY,
      })
    );
  });

  it('refuses a seat pointing at another student response', async () => {
    await assertFails(
      setDoc(doc(asAnon(), `quiz_sessions/${S}/seats/${ANON_UID}`), {
        responseKey: STUDENT_UID,
      })
    );
    await assertFails(
      setDoc(doc(asStudent(), `quiz_sessions/${S}/seats/${OTHER_UID}`), {
        responseKey: STUDENT_UID,
      })
    );
  });

  it('takes a seat in the batch that creates the response', async () => {
    const db = asStudent(OTHER_UID, [CLASS_A]);
    const batch = writeBatch(db);
    batch.set(
      doc(db, `quiz_sessions/${S}/responses/${OTHER_UID}`),
      joinDoc(OTHER_UID, { classId: CLASS_A })
    );
    batch.set(doc(db, `quiz_sessions/${S}/seats/${OTHER_UID}`), {
      responseKey: OTHER_UID,
    });
    await assertSucceeds(batch.commit());
  });

  it('refuses extra fields on a seat and reads of another seat', async () => {
    await assertFails(
      setDoc(doc(asStudent(), `quiz_sessions/${S}/seats/${STUDENT_UID}`), {
        responseKey: STUDENT_UID,
        classId: CLASS_A,
      })
    );
    await seedSeat(S, OTHER_UID, STUDENT_UID);
    await assertFails(
      getDoc(doc(asStudent(), `quiz_sessions/${S}/seats/${OTHER_UID}`))
    );
  });
});

describe('questions for a published result review', () => {
  const S = 'pa-review';
  const contentPath = `quiz_sessions/${S}/content/questions`;
  const read = (uid = STUDENT_UID) => getDoc(doc(asStudent(uid), contentPath));
  const FULL = 'score-responses-and-answers';
  const SHOWS = 'score-and-responses';

  const seed = async (
    session: Record<string, unknown>,
    response: Record<string, unknown> = {},
    row: Partial<Period> = { closeAt: PAST }
  ) => {
    await seedSession(S, {
      accessMode: 'assignment',
      questionsInContent: true,
      periodAccess: {
        [CLASS_A]: period(row),
        [CLASS_B]: period({ label: 'P2' }),
      },
      ...session,
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contentPath), { publicQuestions: [] });
    });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'completed',
      completedAttempts: 1,
      answers: [answer],
      ...response,
    });
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
  };

  it.each([
    ['closed by its time', SHOWS, { closeAt: PAST }],
    ['closed by its time', FULL, { closeAt: PAST }],
    ['closed by hand', FULL, { state: 'closed' as const }],
    ['paused', SHOWS, { state: 'paused' as const }],
  ])(
    'shows them once the class is %s and %s is published',
    async (_name, scoreVisibility, row) => {
      await seed({ scoreVisibility }, {}, row);
      await assertSucceeds(read());
    }
  );

  it('shows them with attempts left, and behind a password already used', async () => {
    await seed({
      scoreVisibility: SHOWS,
      attemptLimit: 3,
      passwordAll: true,
    });
    await assertSucceeds(read());
  });

  it.each([
    ['nothing is published', {}],
    ['none is stored', { scoreVisibility: 'none' }],
    ['only the score is published', { scoreVisibility: 'score-only' }],
    [
      'only the score shows on submit',
      { scoreVisibility: 'none', showScoreOnSubmit: true },
    ],
  ])('hides them while %s', async (_name, session) => {
    await seed(session, { score: 80 });
    await assertFails(read());
  });

  it.each(['joined', 'in-progress'])(
    'hides them from a student whose attempt is %s',
    async (status) => {
      await seed({ scoreVisibility: FULL }, { status });
      await assertFails(read());
    }
  );

  it('hides them from a student with no response, no seat or no submission of their own', async () => {
    await seed({ scoreVisibility: FULL });
    await assertFails(read(OTHER_UID));
    await assertFails(
      setDoc(
        doc(asStudent(OTHER_UID), `quiz_sessions/${S}/seats/${OTHER_UID}`),
        { responseKey: STUDENT_UID }
      )
    );
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      classId: CLASS_A,
    });
    await seedSeat(S, OTHER_UID, OTHER_UID);
    await assertFails(read(OTHER_UID));
  });

  it('follows the one student override before the class level', async () => {
    const shown = (visibility: string, expiresAt?: number) => ({
      resultsOverride: {
        mode: 'shown',
        visibility,
        publishedAt: 1,
        ...(expiresAt ? { expiresAt } : {}),
      },
    });
    const hidden = { resultsOverride: { mode: 'hidden', publishedAt: 1 } };
    await seed({}, shown(SHOWS));
    await assertSucceeds(read());
    await seed({}, shown(FULL, FUTURE));
    await assertSucceeds(read());
    await seed({}, shown(FULL, PAST));
    await assertFails(read());
    await seed({ scoreVisibility: FULL }, shown('score-only'));
    await assertFails(read());
    await seed({ scoreVisibility: FULL }, hidden);
    await assertFails(read());
    await seed(
      { showScoreOnSubmit: true, showRightWrongOnSubmit: true },
      { ...hidden, score: 80 }
    );
    await assertFails(read());
    await seed({ scoreVisibility: FULL }, shown('score-only', PAST));
    await assertSucceeds(read());
  });

  it('shows them when right and wrong show on submit and the score is in', async () => {
    const onSubmit = { showScoreOnSubmit: true, showRightWrongOnSubmit: true };
    await seed(onSubmit, { score: 80 });
    await assertSucceeds(read());
    await seed(onSubmit, { score: null });
    await assertFails(read());
  });

  it('never opens the questions for writing, or the response for another try', async () => {
    await seed({ scoreVisibility: FULL });
    await assertFails(
      setDoc(doc(asStudent(), contentPath), { publicQuestions: [] })
    );
    await assertFails(
      updateDoc(
        doc(asStudent(), `quiz_sessions/${S}/responses/${STUDENT_UID}`),
        {
          answers: [],
          status: 'joined',
          submittedAt: null,
          score: null,
        }
      )
    );
  });
});

describe('content/readAloud', () => {
  const S = 'pa-read-aloud';
  const raPath = `quiz_sessions/${S}/content/readAloud`;
  const withState = (state: 'open' | 'paused' | 'closed') =>
    seedSession(S, {
      accessMode: 'assignment',
      periodAccess: { [CLASS_A]: period({ state }) },
    });

  beforeEach(async () => {
    await withState('open');
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), raPath), { files: {} });
    });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
    });
  });

  it('follows the same period gate as the questions', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), raPath)));
    await assertSucceeds(setDoc(doc(asTeacher(), raPath), { files: {} }));
    await assertFails(getDoc(doc(asStudent(), raPath)));
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), raPath)));
    await assertFails(setDoc(doc(asStudent(), raPath), { files: {} }));
    await withState('closed');
    await assertFails(getDoc(doc(asStudent(), raPath)));
  });
});

describe('Close and Reopen a class (ASSIGNED_TAB D9, D24)', () => {
  const S = 'pa-close';
  const sessionPath = `quiz_sessions/${S}`;
  const assignmentPath = `users/${TEACHER_UID}/quiz_assignments/${S}`;
  const closeRow = (at: number) => ({
    [`periodAccess.${CLASS_A}.state`]: 'closed',
    [`periodAccess.${CLASS_A}.closedAt`]: at,
    [`periodAccess.${CLASS_A}.pausedAt`]: at,
  });
  const reopenRow = {
    [`periodAccess.${CLASS_A}.state`]: 'open',
    [`periodAccess.${CLASS_A}.openAt`]: null,
    [`periodAccess.${CLASS_A}.closeAt`]: null,
    [`periodAccess.${CLASS_A}.closedAt`]: null,
  };
  const respRef = (uid: string) =>
    doc(asStudent(uid), `quiz_sessions/${S}/responses/${uid}`);

  beforeEach(async () => {
    const periodAccess = {
      [CLASS_A]: period(),
      [CLASS_B]: period({ state: 'closed', label: 'P3' }),
    };
    await seedSession(S, {
      accessMode: 'assessment',
      attemptLimit: 1,
      periodAccess,
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), assignmentPath), {
        id: S,
        teacherUid: TEACHER_UID,
        status: 'active',
        periodAccess,
      });
    });
  });

  it('lets the teacher read and write closedAt on the session and the assignment', async () => {
    const db = asTeacher();
    const batch = writeBatch(db);
    batch.update(doc(db, sessionPath), closeRow(Date.now()));
    batch.update(doc(db, assignmentPath), closeRow(Date.now()));
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(db, sessionPath)));
    await assertSucceeds(getDoc(doc(db, assignmentPath)));
    await assertSucceeds(updateDoc(doc(db, sessionPath), reopenRow));
    await assertSucceeds(updateDoc(doc(db, assignmentPath), reopenRow));
  });

  it('never lets a student write closedAt, nor read the assignment', async () => {
    const db = asStudent();
    await assertSucceeds(getDoc(doc(db, sessionPath)));
    await assertFails(updateDoc(doc(db, sessionPath), closeRow(Date.now())));
    await assertFails(
      updateDoc(doc(db, sessionPath), {
        [`periodAccess.${CLASS_A}.closedAt`]: null,
      })
    );
    await assertFails(getDoc(doc(db, assignmentPath)));
    await assertFails(updateDoc(doc(db, assignmentPath), closeRow(1)));
  });

  it("never lets another teacher write closedAt on someone else's quiz", async () => {
    const db = testEnv
      .authenticatedContext('other-teacher', {
        email: 'other@example.org',
        email_verified: true,
      })
      .firestore();
    await assertFails(updateDoc(doc(db, sessionPath), closeRow(Date.now())));
    await assertFails(updateDoc(doc(db, assignmentPath), closeRow(1)));
    await assertFails(getDoc(doc(db, assignmentPath)));
  });

  it('refuses answers once the class is closed, past the flush grace', async () => {
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    await assertSucceeds(
      updateDoc(doc(asTeacher(), sessionPath), closeRow(Date.now() - 20_000))
    );
    await assertFails(
      updateDoc(respRef(OTHER_UID), {
        answers: [answer],
        status: 'in-progress',
      })
    );
  });

  it('D9: after Reopen, a student at the attempt limit stays locked out while another works', async () => {
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'completed',
      submittedAt: 5,
      completedAttempts: 1,
    });
    await seedResponse(S, OTHER_UID, {
      studentUid: OTHER_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    const teacher = asTeacher();
    await assertSucceeds(
      updateDoc(doc(teacher, sessionPath), closeRow(Date.now() - 20_000))
    );
    await assertSucceeds(updateDoc(doc(teacher, sessionPath), reopenRow));
    const retake = {
      status: 'joined',
      answers: [],
      score: null,
      submittedAt: null,
    };
    await assertFails(updateDoc(respRef(STUDENT_UID), retake));
    await assertFails(
      updateDoc(respRef(STUDENT_UID), {
        answers: [answer],
        status: 'in-progress',
        submittedAt: null,
      })
    );
    await assertSucceeds(
      updateDoc(respRef(OTHER_UID), {
        answers: [answer],
        status: 'in-progress',
      })
    );
    await assertSucceeds(
      updateDoc(doc(teacher, sessionPath), { attemptLimit: 2 })
    );
    await assertSucceeds(updateDoc(respRef(STUDENT_UID), retake));
  });
});

describe('a whole-quiz session moved to class rows', () => {
  const S = 'pa-converted';
  const sessionRef = () => doc(asTeacher(), `quiz_sessions/${S}`);
  const resp = () =>
    doc(asStudent(), `quiz_sessions/${S}/responses/${STUDENT_UID}`);
  const writeAnswer = () =>
    updateDoc(resp(), { answers: [answer], status: 'in-progress' });

  beforeEach(async () => {
    await seedSession(S, {
      status: 'paused',
      pausedAt: PAST,
      closeAt: PAST,
      sessionMode: 'submissions',
    });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      status: 'in-progress',
    });
  });

  async function convert(state: Period['state']): Promise<void> {
    const { deleteField } = await import('firebase/firestore');
    await assertSucceeds(
      updateDoc(sessionRef(), {
        status: 'active',
        accessMode: 'assignment',
        periodAccess: {
          [CLASS_A]: period({ state }),
          [CLASS_B]: period({ state }),
        },
        openAt: deleteField(),
        closeAt: deleteField(),
      })
    );
    await assertSucceeds(
      updateDoc(
        doc(asTeacher(), `quiz_sessions/${S}/responses/${STUDENT_UID}`),
        { classId: CLASS_A }
      )
    );
  }

  it('refuses answers before the move, while the whole quiz is paused and closed', async () => {
    await assertFails(writeAnswer());
  });

  it('never lets a student move it or set their own class', async () => {
    await assertFails(
      updateDoc(doc(asStudent(), `quiz_sessions/${S}`), {
        periodAccess: { [CLASS_A]: period() },
      })
    );
    await assertFails(updateDoc(resp(), { classId: CLASS_A }));
  });

  it('lets the teacher fill in a missing class, never change one', async () => {
    const teacherResp = () =>
      doc(asTeacher(), `quiz_sessions/${S}/responses/${STUDENT_UID}`);
    await assertSucceeds(updateDoc(teacherResp(), { classId: CLASS_A }));
    await assertFails(updateDoc(teacherResp(), { classId: CLASS_B }));
    await assertSucceeds(getDoc(teacherResp()));
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: '',
    });
    await assertSucceeds(updateDoc(teacherResp(), { classId: CLASS_B }));
  });

  it('takes answers once the student class row opens', async () => {
    await convert('open');
    await assertSucceeds(writeAnswer());
    await assertSucceeds(getDoc(resp()));
  });

  it('keeps a paused class out except for a running pass', async () => {
    await convert('paused');
    await assertFails(writeAnswer());
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), `quiz_sessions/${S}`), {
        studentAccess: { [STUDENT_UID]: FUTURE },
      });
    });
    await assertSucceeds(writeAnswer());
    await assertSucceeds(getDoc(resp()));
  });
});

describe('quiz passwords', () => {
  const S = 'pa-password';
  const contentPath = `quiz_sessions/${S}/content/questions`;
  const respRef = (db: ReturnType<typeof asStudent>, uid = STUDENT_UID) =>
    doc(db, `quiz_sessions/${S}/responses/${uid}`);

  async function withPasswords(extra: Record<string, unknown>): Promise<void> {
    await seedSession(S, {
      accessMode: 'assessment',
      questionsInContent: true,
      periodAccess: { [CLASS_A]: period() },
      ...extra,
    });
  }

  beforeEach(async () => {
    await withPasswords({ passwordAll: true });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contentPath), { publicQuestions: [] });
    });
  });

  it('refuses a join and the questions until the class password is entered', async () => {
    await assertFails(
      setDoc(respRef(asStudent()), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
    });
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertFails(getDoc(doc(asStudent(), contentPath)));
  });

  it('lets a student join and read the questions once they entered it', async () => {
    await withPasswords({
      passwordAll: true,
      passwordPassed: { [STUDENT_UID]: true },
    });
    await assertSucceeds(
      setDoc(respRef(asStudent()), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('with only student passwords, stops that student and no one else', async () => {
    await withPasswords({ passwordStudents: { [OTHER_UID]: true } });
    await assertSucceeds(
      setDoc(respRef(asStudent()), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await assertFails(
      setDoc(
        respRef(asStudent(OTHER_UID), OTHER_UID),
        joinDoc(OTHER_UID, { classId: CLASS_A })
      )
    );
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('with only student passwords, refuses a new anonymous PIN join but keeps a seated one reading (jiMyp)', async () => {
    await withPasswords({
      accessMode: 'assignment',
      passwordStudents: { [OTHER_UID]: true },
      periodAccess: {
        [CLASS_A]: period(),
        [LOCAL_KEY]: period({ label: 'P5', verified: false }),
      },
    });
    await assertFails(
      setDoc(
        doc(asAnon(), `quiz_sessions/${S}/responses/${ANON_KEY}`),
        joinDoc(ANON_UID, {
          classId: LOCAL_KEY,
          pin: '1234',
          classPeriod: 'P5',
        })
      )
    );
    await seedResponse(S, ANON_KEY, {
      studentUid: ANON_UID,
      classId: LOCAL_KEY,
      pin: '1234',
    });
    await seedSeat(S, ANON_UID, ANON_KEY);
    await assertSucceeds(getDoc(doc(asAnon(), contentPath)));

    await assertSucceeds(
      setDoc(respRef(asStudent()), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('with no password set, an anonymous PIN seat still joins and reads', async () => {
    await withPasswords({
      accessMode: 'assignment',
      periodAccess: {
        [CLASS_A]: period(),
        [LOCAL_KEY]: period({ label: 'P5', verified: false }),
      },
    });
    await assertSucceeds(
      setDoc(
        doc(asAnon(), `quiz_sessions/${S}/responses/${ANON_KEY}`),
        joinDoc(ANON_UID, {
          classId: LOCAL_KEY,
          pin: '1234',
          classPeriod: 'P5',
        })
      )
    );
    await seedSeat(S, ANON_UID, ANON_KEY);
    await assertSucceeds(getDoc(doc(asAnon(), contentPath)));
  });

  it('lets a listed student who entered their password join and read', async () => {
    await withPasswords({
      passwordStudents: { [STUDENT_UID]: true },
      passwordPassed: { [STUDENT_UID]: true },
    });
    await assertSucceeds(
      setDoc(respRef(asStudent()), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await seedSeat(S, STUDENT_UID, STUDENT_UID);
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
  });

  it('keeps a Let in pass behind the password too', async () => {
    await withPasswords({
      passwordAll: true,
      periodAccess: { [CLASS_A]: period({ state: 'closed' }) },
      studentAccess: { [STUDENT_UID]: FUTURE },
    });
    await assertFails(getDoc(doc(asStudent(), contentPath)));
  });

  it('never lets a student mark themselves as passed', async () => {
    await assertFails(
      updateDoc(doc(asStudent(), `quiz_sessions/${S}`), {
        [`passwordPassed.${STUDENT_UID}`]: true,
      })
    );
  });

  it('never lets a student read the saved passwords', async () => {
    const keyPath = `users/${TEACHER_UID}/quiz_assignments/${S}/key/passwords`;
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), keyPath), { everyone: 'Room 12' });
    });
    await assertFails(getDoc(doc(asStudent(), keyPath)));
    await assertSucceeds(getDoc(doc(asTeacher(), keyPath)));
    await assertFails(
      getDoc(
        doc(asStudent(), `quiz_sessions/${S}/password_tries/${STUDENT_UID}`)
      )
    );
  });

  it('still shows the questions to the teacher and after the quiz ends', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), contentPath)));
    await withPasswords({ passwordAll: true, status: 'ended' });
    await assertSucceeds(getDoc(doc(asStudent(OTHER_UID), contentPath)));
  });
});

describe('Let in after the quiz and its class closed (Unlock and Reopen)', () => {
  const S = 'pa-after-close';
  const YESTERDAY = Date.now() - 24 * 60 * 60 * 1000;
  const resp = (uid = STUDENT_UID) =>
    doc(asStudent(uid), `quiz_sessions/${S}/responses/${uid}`);
  const contentPath = `quiz_sessions/${S}/content/questions`;
  const writeAnswer = () =>
    updateDoc(resp(), { answers: [answer], status: 'in-progress' });

  async function closedYesterday(extra = {}): Promise<void> {
    await seedSession(S, {
      accessMode: 'assignment',
      sessionMode: 'student',
      closeAt: YESTERDAY,
      periodAccess: {
        [CLASS_A]: period({
          openAt: YESTERDAY - 3_600_000,
          closeAt: YESTERDAY,
        }),
        [CLASS_B]: period({
          openAt: YESTERDAY - 3_600_000,
          closeAt: YESTERDAY,
        }),
      },
      ...extra,
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), contentPath), { publicQuestions: [] });
    });
  }
  const pass = { studentAccess: { [STUDENT_UID]: FUTURE } };

  it('lets an unlocked student with a pass read the questions and keep answering', async () => {
    await closedYesterday(pass);
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
      unlocked: true,
      unlockedAt: Date.now(),
    });
    await assertSucceeds(getDoc(doc(asStudent(), contentPath)));
    await assertSucceeds(getDoc(resp()));
    await assertSucceeds(writeAnswer());
  });

  it('lets a student who was still working keep answering on a pass alone', async () => {
    await closedYesterday(pass);
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    await assertSucceeds(writeAnswer());
  });

  it('lets a student who never started join on a pass', async () => {
    await closedYesterday(pass);
    await assertSucceeds(
      setDoc(resp(), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
  });

  it('still refuses an unlocked student with no pass', async () => {
    await closedYesterday();
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
      unlocked: true,
      unlockedAt: Date.now(),
    });
    await assertFails(getDoc(doc(asStudent(), contentPath)));
    await assertFails(writeAnswer());
  });

  it('refuses a student when only a classmate has the pass', async () => {
    await closedYesterday({ studentAccess: { [OTHER_UID]: FUTURE } });
    await assertFails(
      setDoc(resp(), joinDoc(STUDENT_UID, { classId: CLASS_A }))
    );
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    await assertFails(writeAnswer());
  });

  it('refuses a pass that ran out, or one on an ended run', async () => {
    await closedYesterday({ studentAccess: { [STUDENT_UID]: PAST } });
    await seedResponse(S, STUDENT_UID, {
      studentUid: STUDENT_UID,
      classId: CLASS_A,
      status: 'in-progress',
    });
    await assertFails(writeAnswer());
    await closedYesterday({ ...pass, status: 'ended', endedAt: YESTERDAY });
    await assertFails(writeAnswer());
  });
});
