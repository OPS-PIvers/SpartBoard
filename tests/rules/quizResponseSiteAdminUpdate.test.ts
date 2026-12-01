// Rules tests: a site admin with no org member doc can update a quiz response without hitting the expression limit.
// Requires a running Firestore emulator (pnpm run test:rules).

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, updateDoc, doc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-response-site-admin-test';
const SESSION_ID = 'session-site-admin';
const TEACHER_UID = 'teacher-uid-site-admin';
const STUDENT_UID = 'student-uid-site-admin';
const ADMIN_EMAIL = 'admin@school.edu';
const RESPONSE_PATH = `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext('site-admin-uid', {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asOtherTeacher = () =>
  testEnv
    .authenticatedContext('other-teacher-uid', {
      email: 'other@school.edu',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

beforeAll(async () => {
  const [hostPart, portPart] = (
    process.env.FIRESTORE_EMULATOR_HOST ?? ''
  ).split(':');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: hostPart || '127.0.0.1',
      port: portPart ? Number(portPart) : 8080,
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    // A plain /admins doc, and no organizations/*/members doc for this email.
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, `quiz_sessions/${SESSION_ID}`), {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'ADMIN1',
      classIds: [],
      attemptLimit: 2,
    });
    await setDoc(doc(db, RESPONSE_PATH), {
      studentUid: STUDENT_UID,
      pin: '01',
      classPeriod: 'period_1',
      joinedAt: 1000,
      score: null,
      status: 'completed',
      completedAttempts: 1,
      answers: [
        { questionId: 'q1', answer: 'A', answeredAt: 1, status: 'submitted' },
      ],
    });
  });
});

describe('site admin without an org member doc updates a quiz response', () => {
  it('can score and unlock the response', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), RESPONSE_PATH), { score: 80, unlocked: true })
    );
  });

  it('can correct an answer', async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), RESPONSE_PATH), {
        answers: [
          { questionId: 'q1', answer: 'B', answeredAt: 1, status: 'submitted' },
        ],
      })
    );
  });

  it('still cannot change the student identity', async () => {
    await assertFails(
      updateDoc(doc(asAdmin(), RESPONSE_PATH), { studentUid: 'someone-else' })
    );
  });

  it('control: a teacher who does not own the session is refused', async () => {
    await assertFails(
      updateDoc(doc(asOtherTeacher(), RESPONSE_PATH), { score: 80 })
    );
  });
});
