import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const PLC_ID = 'plc-1';
const LEAD_UID = 'lead-uid';
const LEAD_EMAIL = 'lead@orono.k12.mn.us';
const ADMIN_UID = 'admin-uid';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const FAILURE = `plc_recompute_failures/${PLC_ID}/recompute_failures/a1`;

let testEnv: RulesTestEnvironment;

const as = (uid: string, email: string) =>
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
    await setDoc(doc(db, 'plcs', PLC_ID), {
      leadUid: LEAD_UID,
      memberUids: [LEAD_UID],
    });
    await setDoc(doc(db, 'admins', ADMIN_EMAIL), {});
    await setDoc(doc(db, FAILURE), { count: 3 });
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('plc_recompute_failures', () => {
  const clients = [
    ['PLC lead', () => as(LEAD_UID, LEAD_EMAIL)],
    ['admin', () => as(ADMIN_UID, ADMIN_EMAIL)],
    ['signed-out', () => testEnv.unauthenticatedContext().firestore()],
  ] as const;

  for (const [name, db] of clients) {
    it(`denies ${name} reads`, async () => {
      await assertFails(getDoc(doc(db(), FAILURE)));
      await assertFails(
        getDocs(
          collection(
            db(),
            `plc_recompute_failures/${PLC_ID}/recompute_failures`
          )
        )
      );
    });

    it(`denies ${name} writes`, async () => {
      await assertFails(
        setDoc(
          doc(db(), `plc_recompute_failures/${PLC_ID}/recompute_failures/a2`),
          {
            count: 0,
          }
        )
      );
      await assertFails(updateDoc(doc(db(), FAILURE), { count: 0 }));
      await assertFails(deleteDoc(doc(db(), FAILURE)));
    });
  }

  it('leaves the count intact for the server', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await assertSucceeds(getDoc(doc(ctx.firestore(), FAILURE)));
    });
  });
});
