// Firestore rules tests for the monitor's Absent block (session `absentUntil`): a marked student
// can't make a first join until the mark ends or the teacher lets them in; a student already
// in keeps going. Shared through `periodJoinOk`, so quiz, Video Activity and seated kinds all hold.
// Requires a running Firestore emulator; invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-absent-block-test';
const TEACHER_UID = 'teacher-uid';
const STUDENT_UID = 'student-uid';
const OTHER_UID = 'other-student-uid';
const CLASS_A = 'class-A';

const PAST = 1_000_000_000_000;
const FUTURE = 4_000_000_000_000;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@example.org',
      email_verified: true,
    })
    .firestore();

const asStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      email: '',
      studentRole: true,
      classIds: [CLASS_A],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

async function seed(path: string, data: Record<string, unknown>) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

const seedQuiz = (id: string, extra: Record<string, unknown> = {}) =>
  seed(`quiz_sessions/${id}`, {
    teacherUid: TEACHER_UID,
    status: 'active',
    classIds: [CLASS_A],
    classId: CLASS_A,
    ...extra,
  });

const quizJoin = (uid: string) => ({
  studentUid: uid,
  joinedAt: 1000,
  score: null,
  answers: [],
  status: 'joined',
  submittedAt: null,
  completedAttempts: 0,
  preSyncVersion: 0,
  classId: CLASS_A,
});

const absent = { absentUntil: { [STUDENT_UID]: FUTURE } };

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
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('quiz join while marked Absent', () => {
  const S = 'quiz-absent';
  const respRef = (uid: string) =>
    doc(asStudent(uid), `quiz_sessions/${S}/responses/${uid}`);

  it('refuses the first join of a marked student', async () => {
    await seedQuiz(S, absent);
    await assertFails(setDoc(respRef(STUDENT_UID), quizJoin(STUDENT_UID)));
  });

  it('still lets a classmate join', async () => {
    await seedQuiz(S, absent);
    await assertSucceeds(setDoc(respRef(OTHER_UID), quizJoin(OTHER_UID)));
  });

  it('lets the student join once the mark has run out', async () => {
    await seedQuiz(S, { absentUntil: { [STUDENT_UID]: PAST } });
    await assertSucceeds(setDoc(respRef(STUDENT_UID), quizJoin(STUDENT_UID)));
  });

  it('lets the student join once the teacher clears the mark', async () => {
    await seedQuiz(S, absent);
    await assertSucceeds(
      updateDoc(doc(asTeacher(), `quiz_sessions/${S}`), { absentUntil: {} })
    );
    await assertSucceeds(setDoc(respRef(STUDENT_UID), quizJoin(STUDENT_UID)));
  });

  it('lets a Let in pass through the mark, but not a pass that has not started', async () => {
    await seedQuiz(S, { ...absent, studentAccess: { [STUDENT_UID]: FUTURE } });
    await assertSucceeds(setDoc(respRef(STUDENT_UID), quizJoin(STUDENT_UID)));
    await testEnv.clearFirestore();
    await seedQuiz(S, {
      ...absent,
      studentAccess: { [STUDENT_UID]: FUTURE },
      studentAccessFrom: { [STUDENT_UID]: FUTURE - 1000 },
    });
    await assertFails(setDoc(respRef(STUDENT_UID), quizJoin(STUDENT_UID)));
  });

  it('leaves a student already in the quiz alone', async () => {
    await seedQuiz(S, absent);
    await seed(`quiz_sessions/${S}/responses/${STUDENT_UID}`, {
      ...quizJoin(STUDENT_UID),
      tabSwitchWarnings: 0,
    });
    await assertSucceeds(
      updateDoc(respRef(STUDENT_UID), {
        answers: [
          { questionId: 'q1', answer: 'A', answeredAt: 1, status: 'draft' },
        ],
      })
    );
    await assertSucceeds(getDoc(respRef(STUDENT_UID)));
  });
});

describe('the absentUntil map on the session', () => {
  const S = 'quiz-absent-map';

  it('is written by the session teacher only', async () => {
    await seedQuiz(S);
    await assertSucceeds(
      updateDoc(doc(asTeacher(), `quiz_sessions/${S}`), absent)
    );
    await assertFails(
      updateDoc(doc(asStudent(), `quiz_sessions/${S}`), { absentUntil: {} })
    );
    await assertFails(
      updateDoc(doc(asStudent(OTHER_UID), `quiz_sessions/${S}`), absent)
    );
  });

  it('is readable by the marked student, who waits on it', async () => {
    await seedQuiz(S, absent);
    await assertSucceeds(getDoc(doc(asStudent(), `quiz_sessions/${S}`)));
  });
});

describe('the shared join gate on other kinds', () => {
  it('refuses a Video Activity join while marked Absent', async () => {
    const S = 'va-absent';
    await seed(`video_activity_sessions/${S}`, {
      teacherUid: TEACHER_UID,
      status: 'active',
      mode: 'submissions',
      classIds: [CLASS_A],
      classId: CLASS_A,
      ...absent,
    });
    const join = (uid: string) => ({
      studentUid: uid,
      joinedAt: 1000,
      score: null,
      answers: [],
      completedAt: null,
      completedAttempts: 0,
      tabSwitchWarnings: 0,
      classId: CLASS_A,
    });
    const ref = (uid: string) =>
      doc(asStudent(uid), `video_activity_sessions/${S}/responses/${uid}`);
    await assertFails(setDoc(ref(STUDENT_UID), join(STUDENT_UID)));
    await assertSucceeds(setDoc(ref(OTHER_UID), join(OTHER_UID)));
  });

  it('refuses a mini-app seat while marked Absent', async () => {
    const S = 'ma-absent';
    await seed(`mini_app_sessions/${S}`, {
      teacherUid: TEACHER_UID,
      appId: 'app-1',
      appTitle: 'Fractions',
      appHtml: '',
      assignmentName: 'Fractions',
      status: 'active',
      mode: 'submissions',
      submissionsEnabled: true,
      classIds: [CLASS_A],
      periodAccess: {
        [CLASS_A]: {
          state: 'open',
          openAt: null,
          closeAt: null,
          bellPeriodId: null,
          verified: true,
          label: 'P1',
        },
      },
      ...absent,
    });
    const seat = (uid: string) =>
      doc(asStudent(uid), `mini_app_sessions/${S}/seats/${uid}`);
    await assertFails(setDoc(seat(STUDENT_UID), { classId: CLASS_A }));
    await assertSucceeds(setDoc(seat(OTHER_UID), { classId: CLASS_A }));
  });
});
