import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'boss@example.com';
const LOG_PATH = 'ai_call_log/2026-10-10__quiz__gemini-3_5-flash-lite';

let testEnv: RulesTestEnvironment;

const signedIn = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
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
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, LOG_PATH), { calls: 3 });
  });
});

describe('ai_call_log', () => {
  it('lets an admin read the call log', async () => {
    await assertSucceeds(getDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH)));
  });

  it('keeps teachers out', async () => {
    await assertFails(
      getDoc(doc(signedIn('t1', 'teacher@example.com'), LOG_PATH))
    );
  });

  it('refuses client writes, even from an admin', async () => {
    await assertFails(
      setDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH), { calls: 0 })
    );
  });
});
