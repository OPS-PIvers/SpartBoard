import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, doc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const SESSION_ID = 'pin-collision-session';
const TEACHER_UID = 'teacher-uid-pc';
const ANON_A_UID = 'anon-a-uid';
const ANON_B_UID = 'anon-b-uid';

const PERIOD = 'period_1';
const PIN = '01';
const COLLIDING_KEY = `pin-${PERIOD}-${PIN}`;

let testEnv: RulesTestEnvironment;

const asAnonA = () =>
  testEnv
    .authenticatedContext(ANON_A_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asAnonB = () =>
  testEnv
    .authenticatedContext(ANON_B_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('quiz_sessions/responses — anonymous PIN deterministic-key collision', () => {
  const responsePath = `quiz_sessions/${SESSION_ID}/responses/${COLLIDING_KEY}`;

  const respDoc = (ownerUid: string) => ({
    studentUid: ownerUid,
    pin: PIN,
    classPeriod: PERIOD,
    joinedAt: 1000,
    score: null,
    answers: [],
    status: 'joined',
    completedAttempts: 0,
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `quiz_sessions/${SESSION_ID}`), {
        teacherUid: TEACHER_UID,
        status: 'active',
        code: 'PCTEST',
      });
      await setDoc(doc(db, responsePath), respDoc(ANON_A_UID));
    });
  });

  it('owner anon A can read their own response at the deterministic key', async () => {
    await assertSucceeds(getDoc(doc(asAnonA(), responsePath)));
  });

  it('different anon B is DENIED reading anon A’s response at the same deterministic key', async () => {
    await assertFails(getDoc(doc(asAnonB(), responsePath)));
  });

  it('different anon B is DENIED creating/overwriting at anon A’s deterministic key', async () => {
    await assertFails(
      setDoc(doc(asAnonB(), responsePath), respDoc(ANON_B_UID))
    );
  });

  it('different anon B is DENIED reading a non-colliding deterministic key (no doc) but CAN create their own', async () => {
    const noConflictPath = `quiz_sessions/${SESSION_ID}/responses/pin-${PERIOD}-02`;
    await assertFails(getDoc(doc(asAnonB(), noConflictPath)));
    await assertSucceeds(
      setDoc(doc(asAnonB(), noConflictPath), {
        ...respDoc(ANON_B_UID),
        pin: '02',
      })
    );
  });
});
