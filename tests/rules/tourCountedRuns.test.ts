import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'admin@example.com';
const TOUR = 'building_guided_learning_tours/s1';
const COUNTED = `${TOUR}/counted/teacher-uid`;
const SHARD = `${TOUR}/stats/counts-0`;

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
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, COUNTED), { runs: [] });
    await setDoc(doc(db, SHARD), { plays: 1 });
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('tour count records', () => {
  it('SECURITY: nobody writes a count or the runs already counted', async () => {
    for (const db of [
      signedIn('teacher-uid', 'teacher@example.com'),
      signedIn('admin-uid', ADMIN_EMAIL),
    ]) {
      for (const path of [COUNTED, SHARD]) {
        await assertFails(setDoc(doc(db, path), { runs: [] }));
        await assertFails(deleteDoc(doc(db, path)));
      }
      await assertFails(getDoc(doc(db, COUNTED)));
    }
  });

  it('an admin reads the split counts and a teacher does not', async () => {
    const stats = `${TOUR}/stats`;
    await assertSucceeds(
      getDocs(collection(signedIn('admin-uid', ADMIN_EMAIL), stats))
    );
    await assertFails(
      getDocs(collection(signedIn('teacher-uid', 'teacher@example.com'), stats))
    );
  });
});
