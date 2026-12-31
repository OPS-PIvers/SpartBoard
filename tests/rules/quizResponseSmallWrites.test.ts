import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  doc,
  increment,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const STUDENT = 'student-small';
const CLASS = 'class-small';
const QUIZ = 'quiz_sessions/sess-small';
const RESP = `${QUIZ}/responses/${STUDENT}`;

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await startFirestoreRulesEnv();
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
});

const answered = (id: string) => ({
  questionId: id,
  answer: 'A',
  answeredAt: 1,
  status: 'submitted',
});

const seed = (response: Record<string, unknown> = {}) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), QUIZ), {
      teacherUid: 'teacher-small',
      status: 'active',
      sessionMode: 'student',
      classIds: [CLASS],
      attemptLimit: 3,
    });
    await setDoc(doc(c.firestore(), RESP), {
      studentUid: STUDENT,
      joinedAt: 1000,
      score: null,
      answers: [answered('q1')],
      status: 'in-progress',
      submittedAt: null,
      completedAttempts: 0,
      preSyncVersion: 0,
      lastWriteAt: Timestamp.fromMillis(1000),
      ...response,
    });
  });

const write = (patch: Record<string, unknown>) =>
  updateDoc(
    doc(
      env
        .authenticatedContext(STUDENT, {
          email: '',
          studentRole: true,
          classIds: [CLASS],
          firebase: { sign_in_provider: 'custom' },
        })
        .firestore(),
      RESP
    ),
    patch
  );

const keysUpTo = (n: number) =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 1]));
const exit = { leftAt: 1, attempt: 0 };

const smallWrites: {
  key: string;
  before?: Record<string, unknown>;
  beforeBad?: Record<string, unknown>;
  good: unknown;
  bad: unknown;
}[] = [
  { key: 'profileBlocked', good: true, bad: 'yes' },
  { key: 'tabExits', good: [exit], bad: [exit, exit] },
  { key: 'stimulusPlays', good: keysUpTo(200), bad: keysUpTo(201) },
  { key: 'stimulusErrors', good: keysUpTo(100), bad: keysUpTo(101) },
  { key: 'handRaisedAt', good: serverTimestamp(), bad: Timestamp.now() },
  { key: 'recordingNoticeAckedAt', good: 1000, bad: 'now' },
  {
    key: 'resultsLockedOut',
    before: { resultsLockedOut: false },
    beforeBad: { resultsLockedOut: true },
    good: true,
    bad: false,
  },
];

const mainWrites: Record<
  string,
  { before: Record<string, unknown>; patch: () => Record<string, unknown> }
> = {
  'on its own': { before: {}, patch: () => ({}) },
  'with an answer': {
    before: {},
    patch: () => ({
      answers: [answered('q1'), answered('q2')],
      lastWriteAt: serverTimestamp(),
    }),
  },
  'with a submission': {
    before: {},
    patch: () => ({
      status: 'completed',
      submittedAt: Date.now(),
      completedAttempts: increment(1),
    }),
  },
  'with a retake': {
    before: { status: 'completed', completedAttempts: 1, submittedAt: 1000 },
    patch: () => ({
      status: 'joined',
      answers: [],
      score: null,
      submittedAt: null,
      lastWriteAt: serverTimestamp(),
    }),
  },
};

describe("each of a quiz response's small writes is checked", () => {
  for (const { key, before, beforeBad, good, bad } of smallWrites) {
    for (const [name, main] of Object.entries(mainWrites)) {
      it(`${key} ${name}: a valid value lands, an invalid one does not`, async () => {
        await seed({ ...main.before, ...(beforeBad ?? before) });
        await assertFails(write({ ...main.patch(), [key]: bad }));
        await seed({ ...main.before, ...before });
        await assertSucceeds(write({ ...main.patch(), [key]: good }));
      });
    }
  }

  it('a valid small write does not carry an invalid one along', async () => {
    await seed();
    await assertFails(write({ handRaisedAt: null, profileBlocked: 'yes' }));
    await assertFails(
      write({ stimulusPlays: { k: 1 }, recordingNoticeAckedAt: -1 })
    );
    await assertSucceeds(
      write({ stimulusPlays: { k: 1 }, recordingNoticeAckedAt: 1 })
    );
  });

  it('a small write does not open a key students may not write', async () => {
    await seed();
    await assertFails(write({ handRaisedAt: null, allowAnyBrowser: true }));
    await assertFails(write({ handRaisedAt: null, unlocked: true }));
    await assertFails(write({ handRaisedAt: null, score: 5 }));
  });
});
