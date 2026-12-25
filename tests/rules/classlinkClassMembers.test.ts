import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'boss@example.com';
const LOG_PATH = 'classlink_class_members/CL1';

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
    await setDoc(doc(db, LOG_PATH), { members: { 'SID-A': 1 } });
  });
});

describe('classlink_class_members', () => {
  it('keeps admins and teachers from reading it', async () => {
    await assertFails(getDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH)));
    await assertFails(
      getDoc(doc(signedIn('t1', 'teacher@example.com'), LOG_PATH))
    );
  });

  it('refuses client writes, even from an admin', async () => {
    await assertFails(
      setDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH), { members: {} })
    );
  });
});
