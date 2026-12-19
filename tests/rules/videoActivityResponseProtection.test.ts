import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, updateDoc, doc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-va-response-protection';
const TEACHER_UID = 'teacher-uid-vrp';
const STUDENT_UID = 'student-uid-vrp';
const SESSION_ID = 'va-session-vrp';
const RESPONSE_KEY = `pin-period_1-01`;
const RESPONSE_PATH = `video_activity_sessions/${SESSION_ID}/responses/${RESPONSE_KEY}`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asStudent = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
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
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `video_activity_sessions/${SESSION_ID}`), {
      teacherUid: TEACHER_UID,
      status: 'active',
      mode: 'submissions',
    });
    await setDoc(doc(db, RESPONSE_PATH), {
      studentUid: STUDENT_UID,
      pin: '01',
      classPeriod: 'period_1',
      joinedAt: 1000,
      score: null,
      answers: [],
      completedAt: null,
      completedAttempts: 0,
      tabSwitchWarnings: 0,
    });
  });
});

describe('video_activity_sessions/{sid}/responses/{rid} — student update whitelist', () => {
  it('allows a legit whitelisted update (answers append, completedAt set)', async () => {
    await assertSucceeds(
      updateDoc(doc(asStudent(), RESPONSE_PATH), {
        answers: [{ questionId: 'q1', value: 'a' }],
        completedAt: Date.now(),
        completedAttempts: 1,
      })
    );
  });

  it('rejects a student write that smuggles a brand-new non-whitelisted field', async () => {
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE_PATH), {
        answers: [{ questionId: 'q1', value: 'a' }],
        pwned: 'arbitrary-injected-value',
      })
    );
  });

  it('rejects a student write that only adds a brand-new non-whitelisted field', async () => {
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE_PATH), {
        pwned: 'arbitrary-injected-value',
      })
    );
  });

  it('rejects a student write that changes an existing non-whitelisted field', async () => {
    await assertFails(
      updateDoc(doc(asStudent(), RESPONSE_PATH), {
        joinedAt: 9999,
      })
    );
  });
});
