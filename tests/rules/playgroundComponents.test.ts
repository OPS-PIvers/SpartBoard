// Firestore security-rules regression for Playground saved components (My components).
// Requires the Firestore emulator: `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

const PROJECT_ID = 'spartboard-playground-components';
const ADMIN_EMAIL = 'boss@example.com';
const OTHER_ADMIN_EMAIL = 'bailey@example.com';
const PATH = 'playground_components/c1';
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
    await setDoc(doc(db, `admins/${OTHER_ADMIN_EMAIL}`), {});
    await setDoc(doc(db, PATH), {
      name: 'Header row',
      w: 200,
      h: 40,
      pieces: [],
    });
  });
});

describe('playground_components', () => {
  it('lets any admin read and list every component', async () => {
    const db = signedIn('a2', OTHER_ADMIN_EMAIL);
    await assertSucceeds(getDoc(doc(db, PATH)));
    await assertSucceeds(getDocs(collection(db, 'playground_components')));
  });

  it('lets any admin create and edit a component', async () => {
    const db = signedIn('a2', OTHER_ADMIN_EMAIL);
    await assertSucceeds(
      setDoc(doc(db, 'playground_components/s2'), { name: 'New' })
    );
    await assertSucceeds(updateDoc(doc(db, PATH), { name: 'Renamed' }));
  });

  it('lets any admin delete any component, then no one reads it', async () => {
    const db = signedIn('a1', ADMIN_EMAIL);
    await assertSucceeds(deleteDoc(doc(db, PATH)));
    const after = await assertSucceeds(getDoc(doc(db, PATH)));
    expect(after.exists()).toBe(false);
    await assertFails(getDoc(doc(signedIn('t1', 'teacher@example.com'), PATH)));
  });

  it('keeps teachers out of reads and writes', async () => {
    const db = signedIn('t1', 'teacher@example.com');
    await assertFails(getDoc(doc(db, PATH)));
    await assertFails(getDocs(collection(db, 'playground_components')));
    await assertFails(
      setDoc(doc(db, 'playground_components/s3'), { name: 'x' })
    );
    await assertFails(updateDoc(doc(db, PATH), { name: 'x' }));
    await assertFails(deleteDoc(doc(db, PATH)));
  });

  it('keeps signed-out and anonymous sessions out', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, PATH)));
    await assertFails(setDoc(doc(anon, 'playground_components/s4'), {}));
    await assertFails(deleteDoc(doc(anon, PATH)));
  });
});
