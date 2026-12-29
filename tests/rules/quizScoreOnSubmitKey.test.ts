import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid-sos';
const OTHER_TEACHER_UID = 'teacher-uid-other';
const STUDENT_UID = 'anon-student-sos';
const KEY_PATH = `users/${TEACHER_UID}/quiz_assignments/a1/key/answers`;
const PUBLISHED_KEY_PATH = `users/${TEACHER_UID}/quiz_assignments/a1/key/published`;
const KEY = {
  questions: [
    {
      id: 'q1',
      type: 'MC',
      points: 1,
      correctAnswer: 'Paris',
      incorrectAnswers: ['Rome'],
    },
  ],
};

let testEnv: RulesTestEnvironment;

const asTeacher = (uid = TEACHER_UID) =>
  testEnv.authenticatedContext(uid, { email: `${uid}@school.edu` }).firestore();
const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), KEY_PATH), KEY);
  });
});

describe('score-on-submit answer key', () => {
  it('lets the owning teacher read, write and delete it', async () => {
    const db = asTeacher();
    await assertSucceeds(getDoc(doc(db, KEY_PATH)));
    await assertSucceeds(setDoc(doc(db, KEY_PATH), KEY));
    await assertSucceeds(deleteDoc(doc(db, KEY_PATH)));
  });

  it('never lets a student read or write it', async () => {
    const db = asStudent();
    await assertFails(getDoc(doc(db, KEY_PATH)));
    await assertFails(setDoc(doc(db, KEY_PATH), KEY));
  });

  it('never lets another teacher read or write it', async () => {
    const db = asTeacher(OTHER_TEACHER_UID);
    await assertFails(getDoc(doc(db, KEY_PATH)));
    await assertFails(setDoc(doc(db, KEY_PATH), KEY));
  });

  it('denies signed-out reads', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, KEY_PATH)));
  });
});

describe('published answer key held for students with attempts left', () => {
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, PUBLISHED_KEY_PATH), {
        revealedAnswers: { q1: 'Paris' },
      });
      await setDoc(doc(db, 'quiz_sessions/a1'), {
        teacherUid: TEACHER_UID,
        assignmentId: 'a1',
        status: 'active',
        attemptLimit: 2,
        code: 'HELD',
        scoreVisibility: 'score-responses-and-answers',
        answerHold: { until: 5000 },
      });
      await setDoc(doc(db, `quiz_sessions/a1/responses/${STUDENT_UID}`), {
        studentUid: STUDENT_UID,
        joinedAt: 1000,
        score: 80,
        answers: [{ questionId: 'q1', answer: 'Paris', answeredAt: 1 }],
        status: 'completed',
        completedAttempts: 1,
        preSyncVersion: 0,
      });
    });
  });

  it('lets only the owning teacher read or write it', async () => {
    const teacher = doc(asTeacher(), PUBLISHED_KEY_PATH);
    await assertSucceeds(getDoc(teacher));
    await assertSucceeds(setDoc(teacher, { revealedAnswers: { q1: 'Rome' } }));
    await assertFails(getDoc(doc(asStudent(), PUBLISHED_KEY_PATH)));
    await assertFails(
      getDoc(doc(asTeacher(OTHER_TEACHER_UID), PUBLISHED_KEY_PATH))
    );
  });

  it('lets the student retake, and never write themselves a key', async () => {
    const mine = doc(asStudent(), `quiz_sessions/a1/responses/${STUDENT_UID}`);
    await assertSucceeds(getDoc(mine));
    await assertFails(updateDoc(mine, { revealedAnswers: { q1: 'Paris' } }));
    await assertSucceeds(
      updateDoc(mine, {
        status: 'joined',
        answers: [],
        score: null,
        submittedAt: null,
      })
    );
  });
});

describe('score-on-submit attempt stamp on a response', () => {
  const SESSION = 'quiz_sessions/s-sos';
  const RESPONSE = `${SESSION}/responses/${STUDENT_UID}`;

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, SESSION), {
        teacherUid: TEACHER_UID,
        assignmentId: 'a1',
        status: 'active',
        code: 'SOSKEY',
        showScoreOnSubmit: true,
      });
      await setDoc(doc(db, RESPONSE), {
        studentUid: STUDENT_UID,
        joinedAt: 1000,
        score: 80,
        answers: [],
        status: 'completed',
        completedAttempts: 1,
        scoredOnSubmitAttempt: 1,
        preSyncVersion: 0,
      });
    });
  });

  it('lets the student read their own response with the stamp', async () => {
    await assertSucceeds(getDoc(doc(asStudent(), RESPONSE)));
  });

  it('lets the student clear their score without touching the stamp', async () => {
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE), { score: null })
    );
  });

  it('never lets the student remove or lower the stamp', async () => {
    const db = asStudent();
    await assertFails(
      updateDoc(doc(db, RESPONSE), {
        score: null,
        scoredOnSubmitAttempt: deleteField(),
      })
    );
    await assertFails(
      updateDoc(doc(db, RESPONSE), { score: null, scoredOnSubmitAttempt: 0 })
    );
  });

  it('lets the teacher clear the stamp when unlocking', async () => {
    await assertSucceeds(
      updateDoc(doc(asTeacher(), RESPONSE), {
        scoredOnSubmitAttempt: deleteField(),
      })
    );
  });
});
