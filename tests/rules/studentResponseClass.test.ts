import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { pickResponseClass } from '@/utils/responseClass';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid';
const STUDENT_UID = 'student-uid';
const SESSION = { classIds: ['class-A', 'class-B', 'schoology:9'] };

let testEnv: RulesTestEnvironment;

const asStudent = (classIds: string[]) =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const attempt = {
  studentUid: STUDENT_UID,
  joinedAt: 1000,
  score: null,
  answers: [],
  completedAttempts: 0,
};

const KINDS = [
  {
    kind: 'quiz',
    session: 'quiz_sessions/s1',
    response: `quiz_sessions/s1/responses/${STUDENT_UID}`,
    join: {
      ...attempt,
      status: 'joined',
      submittedAt: null,
      preSyncVersion: 0,
    },
    work: {
      status: 'in-progress',
      answers: [
        { questionId: 'q1', answer: 'A', answeredAt: 1, status: 'draft' },
      ],
    },
  },
  {
    kind: 'video activity',
    session: 'video_activity_sessions/s1',
    response: `video_activity_sessions/s1/responses/${STUDENT_UID}`,
    join: { ...attempt, completedAt: null, tabSwitchWarnings: 0 },
    work: { answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1 }] },
  },
  {
    kind: 'guided learning',
    session: 'guided_learning_sessions/s1',
    response: `guided_learning_sessions/s1/responses/${STUDENT_UID}`,
    join: {
      sessionId: 's1',
      studentAnonymousId: STUDENT_UID,
      answers: [],
      startedAt: 1,
      completedAt: null,
      score: null,
    },
    work: { answers: [{ stepId: 'q1', answer: 'A', isCorrect: null }] },
  },
  {
    kind: 'flashcards',
    session: 'flashcard_sessions/s1',
    response: `flashcard_sessions/s1/progress/${STUDENT_UID}`,
    join: {
      classId: '',
      cards: {},
      starred: [],
      round: 1,
      studyMs: 0,
      modesUsed: [],
      tests: [],
      lastActiveAt: 1,
    },
    work: { round: 2, lastActiveAt: 2 },
  },
];

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    for (const { session } of KINDS)
      await setDoc(doc(ctx.firestore(), session), {
        id: 's1',
        teacherUid: TEACHER_UID,
        status: 'active',
        kind: 'study',
        mode: 'submissions',
        assignmentMode: 'submissions',
        cards: [],
        classId: SESSION.classIds[0],
        ...SESSION,
      });
  });
});

describe.each(KINDS)('the class a $kind response carries', (k) => {
  it.each([
    ['one session class', ['class-B'], 'class-B'],
    ['two session classes', ['class-B', 'class-A'], 'class-A'],
    ['a class and its linked section', ['schoology:9', 'class-B'], 'class-B'],
    ['a linked section alone', ['schoology:9'], 'schoology:9'],
  ])('is accepted for a student in %s', async (_label, claim, expected) => {
    const classId = pickResponseClass(SESSION, claim);
    expect(classId).toBe(expected);
    const ref = doc(asStudent(claim), k.response);
    await assertSucceeds(setDoc(ref, { ...k.join, classId }));
    await assertSucceeds(updateDoc(ref, k.work));
  });

  it('is refused when the student is not in it', async () => {
    await assertFails(
      setDoc(doc(asStudent(['class-A']), k.response), {
        ...k.join,
        classId: 'class-B',
      })
    );
  });

  it('may still be missing, and that response keeps saving', async () => {
    const ref = doc(asStudent(['class-A', 'class-B']), k.response);
    await assertSucceeds(setDoc(ref, k.join));
    await assertSucceeds(updateDoc(ref, k.work));
  });
});

describe.each(KINDS.slice(0, 2))('a $kind join on a proven PIN', (k) => {
  it('carries the one class its sign-in proved', async () => {
    const classIds = ['class-B'];
    const db = testEnv
      .authenticatedContext(STUDENT_UID, {
        studentRole: true,
        pinLogin: true,
        pinSessionId: 's1',
        orgId: 'orono',
        classIds,
        firebase: { sign_in_provider: 'custom' },
      })
      .firestore();
    const ref = doc(db, k.response);
    await assertSucceeds(
      setDoc(ref, {
        ...k.join,
        pin: '1234',
        classId: pickResponseClass(SESSION, classIds),
      })
    );
    await assertSucceeds(updateDoc(ref, k.work));
  });
});
