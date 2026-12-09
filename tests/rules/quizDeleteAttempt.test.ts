// Firestore security-rules tests for Delete attempt: only deleteQuizAttemptV1 removes an attempt.
// Requires a running Firestore emulator; invoke via `pnpm run test:rules`.
//
// Contract: no client deletes an attempt copy or score entry, or lowers a response's attempt count.
// The session teacher and admins still read the copies the callable leaves; students never do.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-delete-attempt-test';
const TEACHER_UID = 'teacher-attempts';
const OTHER_TEACHER_UID = 'other-teacher-attempts';
const SUB_UID = 'sub-attempts';
const STUDENT_UID = 'student-attempts';
const ADMIN_EMAIL = 'admin-attempts@orono.k12.mn.us';
const SESSION = 'session-attempts';
const EXPIRED = 'session-attempts-expired';
const FUTURE = 4_000_000_000_000;
const PAST = 1_000_000_000_000;

const ATTEMPT = `quiz_sessions/${SESSION}/responses/${STUDENT_UID}/attempts/1`;
const SCORES = `quiz_sessions/${SESSION}/attemptScores/${STUDENT_UID}`;
const CLOSED = `quiz_sessions/${SESSION}/responses/${STUDENT_UID}/attempts/2`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const staff = (uid: string, email = `${uid}@orono.k12.mn.us`) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const student = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      studentRole: true,
      classIds: [],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const anonStudent = () =>
  testEnv
    .authenticatedContext('anon-attempts', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] ?? '127.0.0.1',
      port: Number(
        process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] ?? '8080'
      ),
    },
  });

  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { email: ADMIN_EMAIL });
    await setDoc(doc(db, `quiz_sessions/${SESSION}`), {
      id: SESSION,
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [],
      quizId: 'q1',
      subMonitorUids: [SUB_UID],
      subMonitorUntil: FUTURE,
    });
    await setDoc(doc(db, `quiz_sessions/${EXPIRED}`), {
      id: EXPIRED,
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [],
      quizId: 'q1',
      subMonitorUids: [SUB_UID],
      subMonitorUntil: PAST,
    });
    await setDoc(
      doc(db, `quiz_sessions/${EXPIRED}/responses/${STUDENT_UID}/attempts/1`),
      { n: 1, studentUid: STUDENT_UID, answers: [] }
    );
    await setDoc(
      doc(db, `quiz_sessions/${EXPIRED}/attemptScores/${STUDENT_UID}`),
      { studentUid: STUDENT_UID, attempts: [] }
    );
    await setDoc(doc(db, `quiz_sessions/${SESSION}/responses/${STUDENT_UID}`), {
      studentUid: STUDENT_UID,
      status: 'joined',
      answers: [],
      score: null,
      completedAttempts: 1,
    });
    await setDoc(doc(db, ATTEMPT), {
      n: 1,
      studentUid: STUDENT_UID,
      answers: [{ questionId: 'q1', answer: 'A' }],
    });
    await setDoc(doc(db, CLOSED), {
      n: 2,
      closed: true,
      studentUid: STUDENT_UID,
      answers: [{ questionId: 'q1', answer: 'B' }],
      grading: {},
    });
    await setDoc(doc(db, SCORES), {
      studentUid: STUDENT_UID,
      attempts: [{ n: 1, at: 1, points: 2, max: 2, state: 'scored' }],
    });
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

const RESPONSE = `quiz_sessions/${SESSION}/responses/${STUDENT_UID}`;
const admin = () => staff('admin-uid', ADMIN_EMAIL);

describe('Delete attempt stays server-only', () => {
  it('refuses a client delete of a closed attempt copy, teacher and admin included', async () => {
    await assertFails(deleteDoc(doc(staff(TEACHER_UID), CLOSED)));
    await assertFails(deleteDoc(doc(admin(), CLOSED)));
    await assertFails(deleteDoc(doc(student(STUDENT_UID), CLOSED)));
    await assertFails(deleteDoc(doc(anonStudent(), CLOSED)));
  });

  it('refuses a client delete or edit of the attempt score list', async () => {
    await assertFails(deleteDoc(doc(staff(TEACHER_UID), SCORES)));
    await assertFails(deleteDoc(doc(admin(), SCORES)));
    await assertFails(
      updateDoc(doc(staff(TEACHER_UID), SCORES), { attempts: [] })
    );
    await assertFails(
      setDoc(doc(student(STUDENT_UID), SCORES), {
        studentUid: STUDENT_UID,
        attempts: [],
      })
    );
  });

  it('refuses a student lowering their own attempt count', async () => {
    await assertFails(
      updateDoc(doc(student(STUDENT_UID), RESPONSE), { completedAttempts: 0 })
    );
  });

  it('lets the session teacher and an admin read the copies and scores left behind', async () => {
    await assertSucceeds(getDoc(doc(staff(TEACHER_UID), CLOSED)));
    await assertSucceeds(getDoc(doc(admin(), CLOSED)));
    await assertSucceeds(getDoc(doc(staff(TEACHER_UID), SCORES)));
    await assertSucceeds(
      getDocs(collection(staff(TEACHER_UID), `${RESPONSE}/attempts`))
    );
  });

  it('keeps the copies and scores from students and other teachers', async () => {
    await assertFails(getDoc(doc(student(STUDENT_UID), CLOSED)));
    await assertFails(getDoc(doc(student(STUDENT_UID), SCORES)));
    await assertFails(getDoc(doc(staff(OTHER_TEACHER_UID), CLOSED)));
    await assertFails(getDoc(doc(staff(OTHER_TEACHER_UID), SCORES)));
  });
});
