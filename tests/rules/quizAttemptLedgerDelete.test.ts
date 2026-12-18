import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, deleteDoc, doc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-ledger-delete-test';

const QUIZ_ID = 'quiz-ledger-delete';
const ACTIVITY_ID = 'activity-ledger-delete';
const TEACHER_UID = 'teacher-ledger-uid';
const OTHER_TEACHER_UID = 'other-teacher-ledger-uid';
const STUDENT_UID = 'student-ledger-uid';
const ADMIN_UID = 'admin-ledger-uid';
const ADMIN_EMAIL = 'admin@school.edu';

const QUIZ_LEDGER_EXISTING = `${QUIZ_ID}__${STUDENT_UID}`;
const QUIZ_LEDGER_MISSING = `${QUIZ_ID}__missing-${STUDENT_UID}`;
const VA_LEDGER_EXISTING = `${ACTIVITY_ID}__${STUDENT_UID}`;
const VA_LEDGER_MISSING = `${ACTIVITY_ID}__missing-${STUDENT_UID}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asOtherTeacher = () =>
  testEnv
    .authenticatedContext(OTHER_TEACHER_UID, {
      email: 'other-teacher@school.edu',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: 'student@school.edu',
      studentRole: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

beforeAll(async () => {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  const [hostPart, portPart] = emulatorHost ? emulatorHost.split(':') : [];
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

const quizLedgerDoc = (teacherUid: string) => ({
  quizId: QUIZ_ID,
  studentUid: STUDENT_UID,
  teacherUid,
  completedAttempts: 1,
  lastAttemptAt: 1000,
});

const vaLedgerDoc = (teacherUid: string) => ({
  activityId: ACTIVITY_ID,
  studentUid: STUDENT_UID,
  teacherUid,
  completedAttempts: 1,
  lastAttemptAt: 1000,
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(
      doc(db, `quiz_attempt_ledger/${QUIZ_LEDGER_EXISTING}`),
      quizLedgerDoc(TEACHER_UID)
    );
    await setDoc(
      doc(db, `video_activity_attempt_ledger/${VA_LEDGER_EXISTING}`),
      vaLedgerDoc(TEACHER_UID)
    );
  });
});

describe('quiz_attempt_ledger DELETE', () => {
  it('REGRESSION: the owning teacher can delete a NON-EXISTENT ledger (removeStudent no-ledger path)', async () => {
    await assertSucceeds(
      deleteDoc(doc(asTeacher(), `quiz_attempt_ledger/${QUIZ_LEDGER_MISSING}`))
    );
  });

  it('the owning teacher can delete their own EXISTING ledger', async () => {
    await assertSucceeds(
      deleteDoc(doc(asTeacher(), `quiz_attempt_ledger/${QUIZ_LEDGER_EXISTING}`))
    );
  });

  it('a non-owning teacher CANNOT delete an existing ledger', async () => {
    await assertFails(
      deleteDoc(
        doc(asOtherTeacher(), `quiz_attempt_ledger/${QUIZ_LEDGER_EXISTING}`)
      )
    );
  });

  it('the student CANNOT delete their own existing ledger (would wipe the attempt cap)', async () => {
    await assertFails(
      deleteDoc(doc(asStudent(), `quiz_attempt_ledger/${QUIZ_LEDGER_EXISTING}`))
    );
  });

  it('a student deleting a NON-EXISTENT ledger is an allowed no-op (resource == null; nothing to wipe)', async () => {
    await assertSucceeds(
      deleteDoc(doc(asStudent(), `quiz_attempt_ledger/${QUIZ_LEDGER_MISSING}`))
    );
  });

  it('an admin can delete an existing ledger', async () => {
    await assertSucceeds(
      deleteDoc(doc(asAdmin(), `quiz_attempt_ledger/${QUIZ_LEDGER_EXISTING}`))
    );
  });
});

describe('video_activity_attempt_ledger DELETE', () => {
  it('the owning teacher can delete a NON-EXISTENT VA ledger (parity with quiz ledger)', async () => {
    await assertSucceeds(
      deleteDoc(
        doc(asTeacher(), `video_activity_attempt_ledger/${VA_LEDGER_MISSING}`)
      )
    );
  });

  it('a non-owning teacher CANNOT delete an existing VA ledger', async () => {
    await assertFails(
      deleteDoc(
        doc(
          asOtherTeacher(),
          `video_activity_attempt_ledger/${VA_LEDGER_EXISTING}`
        )
      )
    );
  });
});
