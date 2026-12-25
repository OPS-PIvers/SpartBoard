import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'boss@example.com';
const TEACHER_EMAIL = 'teacher@example.com';
const BLOCK_LIST = 'admin_settings/import_send_block_list';

let testEnv: RulesTestEnvironment;

const signedIn = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asAdmin = () => signedIn('a1', ADMIN_EMAIL);
const asTeacher = () => signedIn('t1', TEACHER_EMAIL);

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
    await setDoc(doc(db, BLOCK_LIST), { patterns: ['*.sis.example/*'] });
  });
});

describe('admin_settings/import_send_block_list', () => {
  it('lets an admin read and save the list', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), BLOCK_LIST)));
    await assertSucceeds(
      setDoc(doc(asAdmin(), BLOCK_LIST), { patterns: [], updatedAt: 2 })
    );
  });

  it('keeps teachers from reading or changing the list', async () => {
    await assertFails(getDoc(doc(asTeacher(), BLOCK_LIST)));
    await assertFails(setDoc(doc(asTeacher(), BLOCK_LIST), { patterns: [] }));
    await assertFails(deleteDoc(doc(asTeacher(), BLOCK_LIST)));
  });
});
