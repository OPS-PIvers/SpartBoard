import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER = 'teacher-times';
const OTHER_TEACHER = 'teacher-times-other';
const SUB = 'sub-times';
const MINE = 'student-times-mine';
const CLASSMATE = 'student-times-classmate';
const CLASS = 'class-times';
const SID = 'session-times';
const SESSION = `quiz_sessions/${SID}`;
const HOUR = 3_600_000;

let env: RulesTestEnvironment;

const staff = (uid: string) =>
  env
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const student = (uid: string) =>
  env
    .authenticatedContext(uid, {
      email: '',
      studentRole: true,
      classIds: [CLASS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const times = (uid: string) => `${SESSION}/student_times/${uid}`;

const pass = (uid: string, from: number, until: number) => ({
  studentAccess: { [uid]: until },
  studentAccessFrom: { [uid]: from },
});

const closedClass = () => ({
  [CLASS]: {
    state: 'closed',
    openAt: null,
    closeAt: null,
    closedAt: Date.now() - HOUR,
    label: 'P1',
  },
});

const openClass = () => ({
  [CLASS]: { state: 'open', openAt: null, closeAt: null, label: 'P1' },
});

async function seed(
  session: Record<string, unknown>,
  docs: Record<string, Record<string, unknown>> = {}
): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, SESSION), {
      teacherUid: TEACHER,
      status: 'active',
      sessionMode: 'student',
      classId: CLASS,
      classIds: [CLASS],
      questionsInContent: true,
      ...session,
    });
    await setDoc(doc(db, `${SESSION}/content/questions`), {
      publicQuestions: [],
    });
    for (const uid of [MINE, CLASSMATE]) {
      await setDoc(doc(db, `${SESSION}/seats/${uid}`), { responseKey: uid });
      await setDoc(doc(db, `${SESSION}/responses/${uid}`), {
        studentUid: uid,
        classId: CLASS,
        joinedAt: 1000,
        score: null,
        answers: [],
        status: 'in-progress',
        submittedAt: null,
        completedAttempts: 0,
        tabSwitchWarnings: 0,
      });
    }
    for (const [uid, data] of Object.entries(docs))
      await setDoc(doc(db, times(uid)), data);
  });
}

const answer = (uid: string) =>
  updateDoc(doc(student(uid), `${SESSION}/responses/${uid}`), {
    answers: [
      { questionId: 'q1', answer: 'A', answeredAt: 1, status: 'submitted' },
    ],
  });

const submit = (uid: string) =>
  updateDoc(doc(student(uid), `${SESSION}/responses/${uid}`), {
    status: 'completed',
    submittedAt: Date.now(),
    completedAttempts: increment(1),
  });

const questions = (uid: string) =>
  getDoc(doc(student(uid), `${SESSION}/content/questions`));

beforeAll(async () => {
  env = await startFirestoreRulesEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

describe('who reads a student times doc', () => {
  beforeEach(() =>
    seed(
      {
        periodAccess: openClass(),
        subMonitorUids: [SUB],
        subMonitorUntil: Date.now() + HOUR,
      },
      { [MINE]: pass(MINE, Date.now(), Date.now() + HOUR) }
    )
  );

  it('the student reads their own', async () => {
    await assertSucceeds(getDoc(doc(student(MINE), times(MINE))));
  });

  it('the student reads their own while there is none', async () => {
    await assertSucceeds(getDoc(doc(student(CLASSMATE), times(CLASSMATE))));
  });

  it('a classmate reads nobody else, one at a time or all at once', async () => {
    const db = student(CLASSMATE);
    await assertFails(getDoc(doc(db, times(MINE))));
    await assertFails(getDocs(collection(db, `${SESSION}/student_times`)));
  });

  it('the teacher and a substitute read them all', async () => {
    for (const uid of [TEACHER, SUB])
      await assertSucceeds(
        getDocs(collection(staff(uid), `${SESSION}/student_times`))
      );
  });

  it('another teacher reads none', async () => {
    await assertFails(getDoc(doc(staff(OTHER_TEACHER), times(MINE))));
  });
});

describe('admins and PIN students on a student times doc', () => {
  const HAND_MADE = 'times-site-admin@orono.k12.mn.us';
  const DOMAIN = 'times-domain-admin@orono.k12.mn.us';
  const BUILDING = 'times-building-admin@orono.k12.mn.us';
  const LAKEVIEW = 'times-domain-admin@lakeview.k12.mn.us';

  const admin = (email: string, claims: Record<string, unknown> = {}) =>
    env
      .authenticatedContext(`uid-${email}`, {
        email,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
        ...claims,
      })
      .firestore();
  const lakeviewAdmin = () => admin(LAKEVIEW, { orgId: 'lakeview' });

  const pinStudent = (uid: string, pinSessionId = SID) =>
    env
      .authenticatedContext(uid, {
        studentRole: true,
        classIds: [CLASS],
        pinLogin: true,
        pinSessionId,
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore();

  const fields = pass(MINE, 0, Date.now() + HOUR);
  const list = `${SESSION}/student_times`;

  const seedTimes = async (session: Record<string, unknown> = {}) => {
    await seed(
      { periodAccess: openClass(), ...session },
      { [MINE]: pass(MINE, Date.now(), Date.now() + HOUR) }
    );
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${HAND_MADE}`), { email: HAND_MADE });
      for (const [email, orgId, roleId] of [
        [DOMAIN, 'orono', 'domain_admin'],
        [BUILDING, 'orono', 'building_admin'],
        [LAKEVIEW, 'lakeview', 'domain_admin'],
      ])
        await setDoc(doc(db, `admins/${email}`), {
          source: 'organizationMembersSync',
          orgId,
          roleId,
        });
    });
  };

  it('a site admin reads them and writes none', async () => {
    await seedTimes();
    for (const email of [HAND_MADE, DOMAIN]) {
      const db = admin(email);
      await assertSucceeds(getDoc(doc(db, times(MINE))));
      await assertSucceeds(getDocs(collection(db, list)));
      await assertFails(setDoc(doc(db, times(MINE)), fields));
      await assertFails(deleteDoc(doc(db, times(MINE))));
    }
  });

  it("a building admin and another district's admin read and write none", async () => {
    await seedTimes();
    for (const db of [admin(BUILDING), lakeviewAdmin()]) {
      await assertFails(getDoc(doc(db, times(MINE))));
      await assertFails(getDocs(collection(db, list)));
      await assertFails(setDoc(doc(db, times(MINE)), fields));
      await assertFails(deleteDoc(doc(db, times(MINE))));
    }
  });

  it("only a hand-made admin reaches another district's session", async () => {
    await seedTimes({ orgId: 'lakeview' });
    await assertSucceeds(getDoc(doc(admin(HAND_MADE), times(MINE))));
    for (const db of [admin(DOMAIN), lakeviewAdmin()]) {
      await assertFails(getDoc(doc(db, times(MINE))));
      await assertFails(getDocs(collection(db, list)));
    }
  });

  it('a PIN token reads only its own, in the session it was proven for', async () => {
    await seedTimes();
    await assertSucceeds(getDoc(doc(pinStudent(MINE), times(MINE))));
    await assertFails(getDoc(doc(pinStudent(CLASSMATE), times(MINE))));
    await assertFails(getDocs(collection(pinStudent(MINE), list)));
    await assertFails(
      getDoc(doc(pinStudent(MINE, 'session-elsewhere'), times(MINE)))
    );
  });

  it('a PIN token writes none, its own included', async () => {
    await seedTimes();
    await assertFails(setDoc(doc(pinStudent(MINE), times(MINE)), fields));
    await assertFails(deleteDoc(doc(pinStudent(MINE), times(MINE))));
    await assertFails(
      setDoc(doc(pinStudent(CLASSMATE), times(CLASSMATE)), fields)
    );
  });
});

describe('who writes a student times doc', () => {
  beforeEach(() =>
    seed({
      periodAccess: closedClass(),
      subMonitorUids: [SUB],
      subMonitorUntil: Date.now() + HOUR,
    })
  );

  it('the teacher writes it with the session, and deletes it', async () => {
    const db = staff(TEACHER);
    const batch = writeBatch(db);
    const fields = pass(MINE, Date.now(), Date.now() + HOUR);
    batch.update(doc(db, SESSION), fields);
    batch.set(doc(db, times(MINE)), fields);
    await assertSucceeds(batch.commit());
    await assertSucceeds(deleteDoc(doc(db, times(MINE))));
  });

  it('the teacher writes a whole class in one batch', async () => {
    await seed({});
    const db = staff(TEACHER);
    const batch = writeBatch(db);
    batch.update(doc(db, SESSION), { dueAt: Date.now() });
    for (let i = 0; i < 60; i++)
      batch.set(doc(db, times(`u${i}`)), pass(`u${i}`, 1, 2), {
        mergeFields: ['studentAccess', 'studentAccessFrom'],
      });
    await assertSucceeds(batch.commit());
  });

  it('nobody else writes it', async () => {
    const fields = pass(MINE, 0, Date.now() + HOUR);
    await assertFails(setDoc(doc(student(MINE), times(MINE)), fields));
    await assertFails(setDoc(doc(student(CLASSMATE), times(MINE)), fields));
    await assertFails(setDoc(doc(staff(SUB), times(MINE)), fields));
    await assertFails(setDoc(doc(staff(OTHER_TEACHER), times(MINE)), fields));
  });
});

describe('a session that hides its student times', () => {
  const hidden = { studentTimesHidden: true };

  it('a pass in the student doc opens a closed class for that student only', async () => {
    await seed(
      { ...hidden, periodAccess: closedClass() },
      { [MINE]: pass(MINE, Date.now() - HOUR, Date.now() + HOUR) }
    );
    await assertSucceeds(questions(MINE));
    await assertSucceeds(answer(MINE));
    await assertSucceeds(submit(MINE));
    await assertFails(questions(CLASSMATE));
    await assertFails(answer(CLASSMATE));
    await assertFails(submit(CLASSMATE));
  });

  it('a pass that starts later or is over opens nothing', async () => {
    for (const [from, until] of [
      [Date.now() + HOUR, Date.now() + 2 * HOUR],
      [Date.now() - 2 * HOUR, Date.now() - HOUR],
    ]) {
      await seed(
        { ...hidden, periodAccess: closedClass() },
        { [MINE]: pass(MINE, from, until) }
      );
      await assertFails(questions(MINE));
      await assertFails(answer(MINE));
    }
  });

  it('own Opens in the student doc keeps that student out of an open class', async () => {
    await seed(
      { ...hidden, periodAccess: openClass() },
      {
        [MINE]: { studentOwnTimes: { [MINE]: { openAt: Date.now() + HOUR } } },
      }
    );
    await assertFails(questions(MINE));
    await assertFails(answer(MINE));
    await assertSucceeds(questions(CLASSMATE));
    await assertSucceeds(answer(CLASSMATE));
  });

  it('a missing student doc falls back to the session', async () => {
    await seed({
      ...hidden,
      periodAccess: closedClass(),
      ...pass(MINE, Date.now() - HOUR, Date.now() + HOUR),
    });
    await assertSucceeds(questions(MINE));
    await assertSucceeds(answer(MINE));
    await assertFails(answer(CLASSMATE));
  });

  it('a pass in the student doc keeps the run open past its close', async () => {
    await seed(
      {
        ...hidden,
        periodAccess: closedClass(),
        closeAt: Date.now() - HOUR,
      },
      { [MINE]: pass(MINE, Date.now() - HOUR, Date.now() + HOUR) }
    );
    await assertSucceeds(answer(MINE));
    await assertFails(answer(CLASSMATE));
  });
});

it('a session without the mark ignores the student doc', async () => {
  await seed(
    { periodAccess: closedClass() },
    { [MINE]: pass(MINE, Date.now() - HOUR, Date.now() + HOUR) }
  );
  await assertFails(questions(MINE));
  await assertFails(answer(MINE));
});
