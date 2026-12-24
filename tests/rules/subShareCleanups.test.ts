import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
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

const PROJECT_ID = 'spartboard-sub-share-cleanups';
const ADMIN_EMAIL = 'boss@example.com';
const HOST_UID = 'host-1';
const RECORD_PATH = 'sub_share_cleanups/shared_boards-share-1';
const RECORD = {
  collection: 'shared_boards',
  shareId: 'share-1',
  hostUid: HOST_UID,
  expiresAt: 1,
  movedAt: 2,
  driveGrants: [{ fileId: 'f1', permissionId: 'p1' }],
};
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const signedIn = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAdmin = () => signedIn('admin-1', ADMIN_EMAIL);
const asHost = () => signedIn(HOST_UID, 'host@example.com');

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
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, RECORD_PATH), RECORD);
  });
});

describe('sub_share_cleanups', () => {
  it('lets an admin read and list cleanup records', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), RECORD_PATH)));
    await assertSucceeds(getDocs(collection(asAdmin(), 'sub_share_cleanups')));
  });

  it('keeps the host, other teachers and anonymous users out', async () => {
    await assertFails(getDoc(doc(asHost(), RECORD_PATH)));
    await assertFails(getDocs(collection(asHost(), 'sub_share_cleanups')));
    await assertFails(
      getDoc(doc(signedIn('t2', 'teacher@example.com'), RECORD_PATH))
    );
    await assertFails(
      getDoc(doc(testEnv.unauthenticatedContext().firestore(), RECORD_PATH))
    );
  });

  it('refuses every client write, even from an admin or the host', async () => {
    for (const db of [asAdmin(), asHost()]) {
      await assertFails(
        setDoc(doc(db, 'sub_share_cleanups/shared_boards-new'), RECORD)
      );
      await assertFails(updateDoc(doc(db, RECORD_PATH), { driveGrants: [] }));
      await assertFails(deleteDoc(doc(db, RECORD_PATH)));
    }
  });
});
