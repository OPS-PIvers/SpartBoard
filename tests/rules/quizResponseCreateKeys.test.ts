// A quiz join writes only the join keys: a read-time field like `_notChosen` or any unknown key is refused.
// Requires a running Firestore emulator: pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-response-create-keys';
const TEACHER = 'teacher-qrck';
const ANON = 'anon-qrck';
const SSO = 'sso-qrck';
const CLASS = 'class-qrck';
const SESSION = 'quiz_sessions/qrck';
const PIN_KEY = 'pin-period_1-4821';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const anonDb = () =>
  testEnv
    .authenticatedContext(ANON, { firebase: { sign_in_provider: 'anonymous' } })
    .firestore();
const ssoDb = () =>
  testEnv
    .authenticatedContext(SSO, {
      studentRole: true,
      classIds: [CLASS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const teacherDb = () =>
  testEnv
    .authenticatedContext(TEACHER, {
      email: 't@school.edu',
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const joinDoc = (uid: string, extra: Record<string, unknown> = {}) => ({
  studentUid: uid,
  joinedAt: Date.now(),
  lastWriteAt: serverTimestamp(),
  status: 'joined',
  answers: [],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
  preSyncVersion: 0,
  ...extra,
});
const ssoJoin = (extra: Record<string, unknown> = {}) =>
  setDoc(
    doc(ssoDb(), `${SESSION}/responses/${SSO}`),
    joinDoc(SSO, { classId: CLASS, classPeriod: 'Period 1', ...extra })
  );
const pinJoin = (extra: Record<string, unknown> = {}) =>
  setDoc(
    doc(anonDb(), `${SESSION}/responses/${PIN_KEY}`),
    joinDoc(ANON, { pin: '4821', classPeriod: 'Period 1', ...extra })
  );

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
    await setDoc(doc(ctx.firestore(), SESSION), {
      teacherUid: TEACHER,
      status: 'active',
      code: 'QRCK',
      classIds: [CLASS],
    });
  });
});

describe('quiz response create: key allowlist', () => {
  it('takes the normal SSO and PIN joins', async () => {
    await assertSucceeds(ssoJoin());
    await assertSucceeds(pinJoin());
  });

  it('refuses a join carrying _notChosen, as a list or a string', async () => {
    await assertFails(ssoJoin({ _notChosen: ['q1', 'q2'] }));
    await assertFails(pinJoin({ _notChosen: ['q1'] }));
    await assertFails(pinJoin({ _notChosen: 'q1' }));
  });

  it('refuses a join carrying any other unknown key', async () => {
    await assertFails(ssoJoin({ somethingElse: true }));
    await assertFails(pinJoin({ _responseKey: 'x' }));
    await assertFails(pinJoin({ grading: null }));
  });

  it('refuses _notChosen added by a student update', async () => {
    await assertSucceeds(pinJoin());
    await assertFails(
      updateDoc(doc(anonDb(), `${SESSION}/responses/${PIN_KEY}`), {
        _notChosen: ['q1'],
      })
    );
  });

  it('keeps reads as they were: the student and the teacher see the joined row', async () => {
    await assertSucceeds(ssoJoin());
    await assertSucceeds(getDoc(doc(ssoDb(), `${SESSION}/responses/${SSO}`)));
    await assertSucceeds(
      getDoc(doc(teacherDb(), `${SESSION}/responses/${SSO}`))
    );
    await assertFails(getDoc(doc(anonDb(), `${SESSION}/responses/${SSO}`)));
  });
});
