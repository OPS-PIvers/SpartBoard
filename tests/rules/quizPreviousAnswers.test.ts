// Firestore security-rules tests for showing a student their previous attempt's answers.
// Requires a running Firestore emulator; invoke via `pnpm run test:rules`.
//
// Contract: the two settings live on the session doc. Students read them there but
// only the session teacher writes them. Turning them on never opens attempt copies
// or attempt scores to the student; the student reaches their last attempt only
// through getMyPreviousAnswersV1, which applies the settings.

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
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-previous-answers-test';
const TEACHER_UID = 'teacher-prev';
const OTHER_TEACHER_UID = 'other-teacher-prev';
const STUDENT_UID = 'student-prev';
const SESSION = 'session-prev';
const SESSION_PATH = `quiz_sessions/${SESSION}`;
const RESPONSE = `${SESSION_PATH}/responses/${STUDENT_UID}`;
const COPY = `${RESPONSE}/attempts/1`;
const SCORES = `${SESSION_PATH}/attemptScores/${STUDENT_UID}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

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
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
      studentRole: true,
      classIds: [],
      firebase: { sign_in_provider: 'custom' },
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
    await setDoc(doc(db, SESSION_PATH), {
      id: SESSION,
      teacherUid: TEACHER_UID,
      status: 'active',
      sessionMode: 'student',
      classIds: [],
      quizId: 'q1',
      attemptLimit: 3,
      showPreviousAnswers: true,
      showPreviousVerdicts: true,
    });
    await setDoc(doc(db, RESPONSE), {
      studentUid: STUDENT_UID,
      status: 'joined',
      answers: [],
      score: null,
      completedAttempts: 1,
    });
    await setDoc(doc(db, COPY), {
      n: 1,
      closed: true,
      studentUid: STUDENT_UID,
      answers: [{ questionId: 'q1', answer: 'B', isCorrect: false }],
    });
    await setDoc(doc(db, SCORES), {
      studentUid: STUDENT_UID,
      attempts: [{ n: 1, at: 1, points: 0, max: 1, state: 'scored' }],
    });
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('previous answers settings', () => {
  it('lets the student read the settings on the session', async () => {
    await assertSucceeds(getDoc(doc(student(STUDENT_UID), SESSION_PATH)));
  });

  it('keeps the last attempt copy and scores hidden from the student with both settings on', async () => {
    await assertFails(getDoc(doc(student(STUDENT_UID), COPY)));
    await assertFails(
      getDocs(collection(student(STUDENT_UID), `${RESPONSE}/attempts`))
    );
    await assertFails(getDoc(doc(student(STUDENT_UID), SCORES)));
  });

  it('lets the session teacher read the copy', async () => {
    await assertSucceeds(getDoc(doc(staff(TEACHER_UID), COPY)));
  });

  it('lets only the session teacher change the settings', async () => {
    await assertFails(
      updateDoc(doc(student(STUDENT_UID), SESSION_PATH), {
        showPreviousVerdicts: true,
      })
    );
    await assertFails(
      updateDoc(doc(student(STUDENT_UID), SESSION_PATH), {
        showPreviousAnswers: false,
      })
    );
    await assertFails(
      updateDoc(doc(staff(OTHER_TEACHER_UID), SESSION_PATH), {
        showPreviousVerdicts: false,
      })
    );
    await assertSucceeds(
      updateDoc(doc(staff(TEACHER_UID), SESSION_PATH), {
        showPreviousVerdicts: false,
      })
    );
    await assertSucceeds(
      updateDoc(doc(staff(TEACHER_UID), SESSION_PATH), {
        showPreviousAnswers: false,
      })
    );
  });

  it('refuses a student write to the copy', async () => {
    await assertFails(
      updateDoc(doc(student(STUDENT_UID), COPY), { closed: false })
    );
    await assertFails(
      setDoc(doc(student(STUDENT_UID), `${RESPONSE}/attempts/2`), {
        n: 2,
        studentUid: STUDENT_UID,
        answers: [],
      })
    );
  });
});
