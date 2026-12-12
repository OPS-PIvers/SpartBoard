// organizations/{orgId}/classlink_integration/config is Admin SDK only (functions/src/classlinkCredentials.ts).
// Requires the Firestore emulator: `pnpm run test:rules`.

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
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-org-classlink-config';
const ORG_ID = 'other-district';
const SUPER_EMAIL = 'super@example.com';
const ADMIN_EMAIL = 'admin@other.example';
const TEACHER_EMAIL = 'teacher@other.example';
const ORONO_EMAIL = 'teacher@orono.k12.mn.us';
const CONFIG_PATH = `organizations/${ORG_ID}/classlink_integration/config`;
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

const personas = () => [
  { label: 'super admin', db: signedIn('s1', SUPER_EMAIL) },
  { label: 'district admin', db: signedIn('a1', ADMIN_EMAIL) },
  { label: 'district teacher', db: signedIn('t1', TEACHER_EMAIL) },
  { label: 'another district', db: signedIn('o1', ORONO_EMAIL) },
];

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
    await setDoc(doc(db, `admins/${SUPER_EMAIL}`), {});
    await setDoc(doc(db, `organizations/${ORG_ID}`), { id: ORG_ID });
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${ADMIN_EMAIL}`), {
      email: ADMIN_EMAIL,
      orgId: ORG_ID,
      roleId: 'domain_admin',
      status: 'active',
      buildingIds: [],
    });
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${TEACHER_EMAIL}`), {
      email: TEACHER_EMAIL,
      orgId: ORG_ID,
      roleId: 'teacher',
      status: 'active',
      buildingIds: [],
    });
    await setDoc(doc(db, `organizations/${ORG_ID}/buildings/b1`), {
      name: 'B1',
    });
    await setDoc(doc(db, CONFIG_PATH), {
      tenantUrl: 'https://other.oneroster.example',
      clientId: 'other-id',
      clientSecretName: 'CLASSLINK_ORG_OTHER',
    });
  });
});

describe('org ClassLink config', () => {
  it('lets a district admin read other org subcollections (control)', async () => {
    await assertSucceeds(
      getDoc(
        doc(signedIn('a1', ADMIN_EMAIL), `organizations/${ORG_ID}/buildings/b1`)
      )
    );
  });

  it('refuses every client read, even a super admin', async () => {
    for (const { db } of personas()) {
      await assertFails(getDoc(doc(db, CONFIG_PATH)));
      await assertFails(
        getDocs(collection(db, `organizations/${ORG_ID}/classlink_integration`))
      );
      await assertFails(getDocs(collectionGroup(db, 'classlink_integration')));
    }
  });

  it('refuses every client write, even a super admin', async () => {
    for (const { db } of personas()) {
      await assertFails(
        setDoc(doc(db, CONFIG_PATH), {
          tenantUrl: 'https://evil.example',
          clientId: 'x',
          clientSecretName: 'CLASSLINK_ORG_X',
        })
      );
      await assertFails(updateDoc(doc(db, CONFIG_PATH), { enabled: false }));
      await assertFails(deleteDoc(doc(db, CONFIG_PATH)));
      await assertFails(
        setDoc(doc(db, `organizations/${ORG_ID}/classlink_integration/new`), {
          clientId: 'x',
        })
      );
    }
  });
});
