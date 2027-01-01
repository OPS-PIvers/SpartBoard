import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteField,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-discard';
const STUDENT_UID = 'student-discard';
const CLASS_ID = 'class-discard';
const QUIZ = 'quiz_sessions/quiz-discard';
const RESPONSE = `${QUIZ}/responses/${STUDENT_UID}`;

let testEnv: RulesTestEnvironment;

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: `${STUDENT_UID}@school.edu`,
      studentRole: true,
      classIds: [CLASS_ID],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 't@school.edu',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

const seed = async (path: string, data: Record<string, unknown>) => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
};

const response = (extra: Record<string, unknown> = {}) => ({
  studentUid: STUDENT_UID,
  pin: '',
  joinedAt: 1000,
  score: null,
  answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1, status: 'draft' }],
  status: 'completed',
  submittedAt: Date.now() - 60_000,
  completedAttempts: 1,
  preSyncVersion: 0,
  ...extra,
});

const retake = {
  status: 'joined',
  answers: [],
  score: null,
  submittedAt: null,
  preSyncVersion: 0,
  lastWriteAt: serverTimestamp(),
};

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seed(QUIZ, {
    teacherUid: TEACHER_UID,
    status: 'active',
    code: 'DISC01',
    sessionMode: 'student',
    classId: CLASS_ID,
    classIds: [CLASS_ID],
    attemptLimit: 2,
  });
});

describe('quiz retake cap with dropped blank retakes', () => {
  it('allows a retake while answered plus dropped attempts are under the limit', async () => {
    await seed(RESPONSE, response());
    await assertSucceeds(updateDoc(doc(asStudent(), RESPONSE), retake));
  });

  it('refuses a retake once a dropped blank retake used the last slot', async () => {
    await seed(RESPONSE, response({ discardedAttempts: 1 }));
    await assertFails(updateDoc(doc(asStudent(), RESPONSE), retake));
  });

  it('still allows the retake on an unlimited session', async () => {
    await seed(QUIZ, {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'DISC01',
      sessionMode: 'student',
      classId: CLASS_ID,
      classIds: [CLASS_ID],
      attemptLimit: null,
    });
    await seed(RESPONSE, response({ discardedAttempts: 5 }));
    await assertSucceeds(updateDoc(doc(asStudent(), RESPONSE), retake));
  });

  it('refuses a student lowering or clearing the count', async () => {
    await seed(RESPONSE, response({ discardedAttempts: 1 }));
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), { ...retake, discardedAttempts: 0 })
    );
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), { discardedAttempts: -1 })
    );
  });

  it('refuses a join that forges the count', async () => {
    const join = {
      ...response(),
      status: 'joined',
      answers: [],
      submittedAt: null,
      completedAttempts: 0,
    };
    await assertSucceeds(setDoc(doc(asStudent(), RESPONSE), join));
    await testEnv.clearFirestore();
    await seed(QUIZ, {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'DISC01',
      sessionMode: 'student',
      classId: CLASS_ID,
      classIds: [CLASS_ID],
      attemptLimit: 2,
    });
    await assertFails(
      setDoc(doc(asStudent(), RESPONSE), { ...join, discardedAttempts: -5 })
    );
  });

  it('lets the student and the teacher read it, and the teacher change it', async () => {
    await seed(RESPONSE, response({ discardedAttempts: 1 }));
    await assertSucceeds(getDoc(doc(asStudent(), RESPONSE)));
    await assertSucceeds(getDoc(doc(asTeacher(), RESPONSE)));
    await assertSucceeds(
      updateDoc(doc(asTeacher(), RESPONSE), { discardedAttempts: 0 })
    );
  });
});

describe('the list of deleted attempts', () => {
  const listed = { completedAttempts: 2, deletedAttempts: [1] };
  const open = { status: 'in-progress', submittedAt: null };

  beforeEach(() =>
    seed(QUIZ, {
      teacherUid: TEACHER_UID,
      status: 'active',
      code: 'DISC01',
      sessionMode: 'student',
      classId: CLASS_ID,
      classIds: [CLASS_ID],
      attemptLimit: 3,
    })
  );

  it('rides along with a retake, an answer and a submission', async () => {
    await seed(RESPONSE, response(listed));
    await assertSucceeds(updateDoc(doc(asStudent(), RESPONSE), retake));
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE), {
        status: 'in-progress',
        answers: response().answers,
        lastWriteAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE), {
        status: 'completed',
        submittedAt: Date.now(),
        completedAttempts: increment(1),
      })
    );
    const saved = await getDoc(doc(asStudent(), RESPONSE));
    expect(saved.data()).toMatchObject({
      completedAttempts: 3,
      deletedAttempts: [1],
    });
  });

  it('refuses a student changing it', async () => {
    await seed(RESPONSE, response({ ...listed, ...open }));
    for (const deletedAttempts of [[], [1, 2], deleteField()])
      await assertFails(
        updateDoc(doc(asStudent(), RESPONSE), {
          deletedAttempts,
          lastWriteAt: serverTimestamp(),
        })
      );
  });
});

describe('added time on a retake', () => {
  const added = { supportRun: { extraMs: 300_000 } };
  const open = { status: 'in-progress', submittedAt: null };

  it('lets a retake clear the last attempt added time', async () => {
    await seed(RESPONSE, response(added));
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE), {
        ...retake,
        supportRun: deleteField(),
      })
    );
  });

  it('refuses a retake that writes added time', async () => {
    await seed(RESPONSE, response(added));
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), {
        ...retake,
        supportRun: { extraMs: 3_600_000 },
      })
    );
  });

  it('refuses clearing added time mid-attempt', async () => {
    await seed(RESPONSE, response({ ...open, ...added }));
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE), { lastWriteAt: serverTimestamp() })
    );
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), {
        supportRun: deleteField(),
        lastWriteAt: serverTimestamp(),
      })
    );
  });

  it('refuses clearing a live pause mid-attempt', async () => {
    await seed(
      RESPONSE,
      response({ ...open, supportRun: { extraMs: 0, pausedAt: Date.now() } })
    );
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), { supportRun: deleteField() })
    );
  });

  it('refuses clearing it while resuming an unlocked attempt', async () => {
    await seed(RESPONSE, response({ ...added, unlocked: true }));
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE), {
        status: 'in-progress',
        submittedAt: null,
        supportRun: deleteField(),
      })
    );
  });
});
