import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
  setDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER = 'teacher-mod';
const LEVEL1 = 'student-mod-1';
const LEVEL2 = 'student-mod-2';
const SAVED1 = 'student-mod-saved-1';
const SAVED2 = 'student-mod-saved-2';
const PLAIN = 'student-mod-plain';
const FORGED = 'student-mod-forged';
const OPEN = 'session-mod-open';
const CLOSED = 'session-mod-closed';
const RUNNING = 'session-mod-running';
const CLASS = 'class-mod';
const STUDENTS = [LEVEL1, LEVEL2, SAVED1, SAVED2, PLAIN, FORGED];

let testEnv: RulesTestEnvironment;

const staff = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const student = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: '',
      studentRole: true,
      classIds: [CLASS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const anon = () =>
  testEnv
    .authenticatedContext('anon-mod', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

type Db = ReturnType<typeof staff>;
const level = (db: Db, session: string, n: 1 | 2) =>
  doc(db, 'quiz_sessions', session, 'modified', `level${n}`);

const period = (state: 'open' | 'closed') => ({
  [CLASS]: { state, openAt: null, closeAt: null, label: 'P1' },
});

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const overrides: Record<string, Record<string, unknown>> = {
      [LEVEL1]: { modifiedQuestions: true },
      [LEVEL2]: { modifiedQuestions: true, modificationLevel: 2 },
      [PLAIN]: { readAloud: true },
      [FORGED]: { modifiedQuestions: true, modificationLevel: 2 },
    };
    const saved: Record<string, number> = { [SAVED1]: 1, [SAVED2]: 2 };
    for (const id of [OPEN, CLOSED, RUNNING]) {
      const session = doc(db, 'quiz_sessions', id);
      await setDoc(session, {
        teacherUid: TEACHER,
        assignmentId: id,
        status: 'active',
        classIds: [CLASS],
        modifiedHidden: true,
        ...(id === OPEN
          ? {}
          : {
              questionsInContent: true,
              periodAccess: period(id === CLOSED ? 'closed' : 'open'),
            }),
      });
      for (const n of [1, 2])
        await setDoc(doc(session, 'modified', `level${n}`), { questions: [] });
      for (const uid of STUDENTS) {
        await setDoc(doc(session, 'responses', uid), {
          studentUid: uid,
          classId: CLASS,
          status: 'in-progress',
          answers: [],
          ...(uid in saved ? { modificationLevel: saved[uid] } : {}),
        });
        await setDoc(doc(session, 'seats', uid), { responseKey: uid });
        if (overrides[uid])
          await setDoc(doc(db, 'student_assignments', uid, 'items', id), {
            sessionId: id,
            kind: 'quiz',
            teacherUid: uid === FORGED ? 'another-teacher' : TEACHER,
            override: overrides[uid],
          });
      }
    }
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('quiz modified wording docs', () => {
  it.each([OPEN, RUNNING])(
    'gives a student only their own level in %s',
    async (session) => {
      await assertSucceeds(getDoc(level(student(LEVEL1), session, 1)));
      await assertFails(getDoc(level(student(LEVEL1), session, 2)));
      await assertSucceeds(getDoc(level(student(LEVEL2), session, 1)));
      await assertSucceeds(getDoc(level(student(LEVEL2), session, 2)));
    }
  );

  it('keeps a level readable from the student’s own saved response', async () => {
    await assertSucceeds(getDoc(level(student(SAVED1), OPEN, 1)));
    await assertFails(getDoc(level(student(SAVED1), OPEN, 2)));
    await assertSucceeds(getDoc(level(student(SAVED2), OPEN, 1)));
    await assertSucceeds(getDoc(level(student(SAVED2), OPEN, 2)));
  });

  it.each([1, 2] as const)(
    'denies level %i to a classmate, another teacher and an anonymous caller',
    async (n) => {
      for (const session of [OPEN, RUNNING]) {
        await assertFails(getDoc(level(student(PLAIN), session, n)));
        await assertFails(getDoc(level(student(FORGED), session, n)));
        await assertFails(getDoc(level(student('outsider'), session, n)));
        await assertFails(getDoc(level(staff('teacher-other'), session, n)));
        await assertFails(getDoc(level(anon(), session, n)));
      }
    }
  );

  it('waits for the class to open, like the questions themselves', async () => {
    await assertFails(getDoc(level(student(LEVEL2), CLOSED, 1)));
    await assertFails(getDoc(level(student(LEVEL2), CLOSED, 2)));
    await assertSucceeds(getDoc(level(staff(TEACHER), CLOSED, 2)));
  });

  it.each([LEVEL1, SAVED1, PLAIN, FORGED])(
    'does not list both levels for %s, who lacks Level 2',
    async (uid) => {
      await assertFails(
        getDocs(collection(student(uid), 'quiz_sessions', OPEN, 'modified'))
      );
    }
  );

  it('stops a student from giving themselves a level', async () => {
    const db = student(PLAIN);
    await assertFails(
      setDoc(
        doc(db, 'quiz_sessions', OPEN, 'responses', PLAIN),
        { modificationLevel: 2 },
        { merge: true }
      )
    );
    await assertFails(
      setDoc(doc(db, 'student_assignments', PLAIN, 'items', OPEN), {
        teacherUid: TEACHER,
        override: { modifiedQuestions: true },
      })
    );
  });

  it('lets only the session teacher write and delete them', async () => {
    const next = { questions: [{ id: 'q1', modifiedText: 'Easier' }] };
    for (const db of [student(LEVEL2), staff('teacher-other'), anon()]) {
      await assertFails(setDoc(level(db, OPEN, 2), next));
      await assertFails(deleteDoc(level(db, OPEN, 2)));
    }
    await assertSucceeds(setDoc(level(staff(TEACHER), OPEN, 2), next));
    const read = await getDoc(level(student(LEVEL2), OPEN, 2));
    expect(read.data()).toEqual(next);
    await assertSucceeds(deleteDoc(level(staff(TEACHER), OPEN, 2)));
  });
});

describe('quiz modified wording for admins, substitutes and ended quizzes', () => {
  const ENDED = 'session-mod-ended';
  const SUBBED = 'session-mod-subbed';
  const SUB = 'sub-mod';
  const LATE_SUB = 'sub-mod-expired';
  const HAND_MADE = 'mod-site-admin@orono.k12.mn.us';
  const DOMAIN = 'mod-domain-admin@orono.k12.mn.us';

  const admin = (email: string) =>
    testEnv
      .authenticatedContext(`uid-${email}`, {
        email,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'admins', HAND_MADE), { email: HAND_MADE });
      await setDoc(doc(db, 'admins', DOMAIN), {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'domain_admin',
      });
      const base = {
        teacherUid: TEACHER,
        classIds: [CLASS],
        modifiedHidden: true,
        questionsInContent: true,
        periodAccess: period('closed'),
      };
      const sessions: [string, Record<string, unknown>][] = [
        [ENDED, { status: 'ended' }],
        [
          SUBBED,
          {
            status: 'active',
            subMonitorUids: [SUB],
            subMonitorUntil: Date.now() + 3_600_000,
          },
        ],
        [
          `${SUBBED}-past`,
          {
            status: 'active',
            subMonitorUids: [LATE_SUB],
            subMonitorUntil: Date.now() - 1000,
          },
        ],
      ];
      for (const [id, extra] of sessions) {
        const session = doc(db, 'quiz_sessions', id);
        await setDoc(session, { ...base, ...extra, assignmentId: id });
        for (const n of [1, 2])
          await setDoc(doc(session, 'modified', `level${n}`), {
            questions: [],
          });
      }
      const ended = doc(db, 'quiz_sessions', ENDED);
      for (const uid of [LEVEL1, LEVEL2, PLAIN]) {
        await setDoc(doc(ended, 'responses', uid), {
          studentUid: uid,
          classId: CLASS,
          status: 'completed',
          answers: [],
        });
        await setDoc(doc(ended, 'seats', uid), { responseKey: uid });
      }
      for (const [uid, modificationLevel] of [
        [LEVEL1, 1],
        [LEVEL2, 2],
      ] as const)
        await setDoc(doc(db, 'student_assignments', uid, 'items', ENDED), {
          sessionId: ENDED,
          kind: 'quiz',
          teacherUid: TEACHER,
          override: { modifiedQuestions: true, modificationLevel },
        });
    });
  });

  it.each([1, 2] as const)(
    'lets a site admin and a substitute read level %i before the class opens',
    async (n) => {
      for (const db of [admin(HAND_MADE), admin(DOMAIN), staff(SUB)])
        await assertSucceeds(getDoc(level(db, SUBBED, n)));
    }
  );

  it('refuses a substitute whose monitoring has ended', async () => {
    await assertFails(getDoc(level(staff(LATE_SUB), `${SUBBED}-past`, 1)));
  });

  it('gives a student only their own level after the quiz ends', async () => {
    await assertSucceeds(getDoc(level(student(LEVEL1), ENDED, 1)));
    await assertFails(getDoc(level(student(LEVEL1), ENDED, 2)));
    await assertSucceeds(getDoc(level(student(LEVEL2), ENDED, 1)));
    await assertSucceeds(getDoc(level(student(LEVEL2), ENDED, 2)));
    await assertFails(getDoc(level(student(PLAIN), ENDED, 1)));
    await assertFails(getDoc(level(student(PLAIN), ENDED, 2)));
  });
});
