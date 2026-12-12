// organizations/{orgId}/district_settings is read by the district's own members and written only by orgAdminV1.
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

const PROJECT_ID = 'spartboard-district-settings';
const ORG_ID = 'other-district';
const OTHER_ORG = 'third-district';
const SUPER_EMAIL = 'super@orono.k12.mn.us';
const ADMIN_EMAIL = 'admin@other.example';
const TEACHER_EMAIL = 'teacher@other.example';
const GONE_EMAIL = 'gone@other.example';
const STUDENT_EMAIL = 'student@other.example';
const THIRD_ADMIN = 'admin@third.example';
const ORONO_TEACHER = 'teacher@orono.k12.mn.us';
const PATH = `organizations/${ORG_ID}/district_settings/access`;
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const signedIn = (uid: string, email: string, extra = {}) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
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
    const member = (
      org: string,
      email: string,
      roleId: string,
      status = 'active'
    ) =>
      setDoc(doc(db, `organizations/${org}/members/${email}`), {
        email,
        orgId: org,
        roleId,
        status,
        buildingIds: [],
      });
    await member('orono', SUPER_EMAIL, 'super_admin');
    await member('orono', ORONO_TEACHER, 'teacher');
    await member(ORG_ID, ADMIN_EMAIL, 'domain_admin');
    await member(ORG_ID, TEACHER_EMAIL, 'teacher');
    await member(ORG_ID, GONE_EMAIL, 'teacher', 'inactive');
    await member(ORG_ID, STUDENT_EMAIL, 'student');
    await member(OTHER_ORG, THIRD_ADMIN, 'domain_admin');
    await setDoc(doc(db, `organizations/${ORG_ID}`), { id: ORG_ID });
    await setDoc(doc(db, PATH), { widgetsOff: ['clock'], featuresOff: [] });
  });
});

describe('district settings reads', () => {
  it("lets the district's own admin and teachers read, and a super admin", async () => {
    for (const db of [
      signedIn('a1', ADMIN_EMAIL),
      signedIn('t1', TEACHER_EMAIL),
      signedIn('s1', SUPER_EMAIL),
    ]) {
      await assertSucceeds(getDoc(doc(db, PATH)));
      await assertSucceeds(
        getDocs(collection(db, `organizations/${ORG_ID}/district_settings`))
      );
    }
  });

  it('refuses other districts, Orono teachers, deactivated, student, unverified and anonymous callers', async () => {
    for (const [label, db] of [
      ['third district admin', signedIn('x1', THIRD_ADMIN)],
      ['orono teacher', signedIn('o1', ORONO_TEACHER)],
      ['deactivated', signedIn('g1', GONE_EMAIL)],
      ['student', signedIn('st1', STUDENT_EMAIL, { orgId: ORG_ID })],
      ['unverified', signedIn('u1', TEACHER_EMAIL, { email_verified: false })],
      ['anonymous', testEnv.unauthenticatedContext().firestore()],
    ] as const) {
      await assertFails(getDoc(doc(db, PATH))).catch((e: Error) => {
        throw new Error(`${label}: ${e.message}`);
      });
    }
  });

  it('refuses a collection-group read, even for a super admin', async () => {
    await assertFails(
      getDocs(collectionGroup(signedIn('s1', SUPER_EMAIL), 'district_settings'))
    );
  });
});

describe('district settings writes', () => {
  it('refuses every client write, even the district admin and a super admin', async () => {
    for (const db of [
      signedIn('a1', ADMIN_EMAIL),
      signedIn('t1', TEACHER_EMAIL),
      signedIn('s1', SUPER_EMAIL),
      signedIn('x1', THIRD_ADMIN),
    ]) {
      await assertFails(
        setDoc(doc(db, PATH), { widgetsOff: [], featuresOff: [] })
      );
      await assertFails(updateDoc(doc(db, PATH), { widgetsOff: [] }));
      await assertFails(deleteDoc(doc(db, PATH)));
      await assertFails(
        setDoc(doc(db, `organizations/${OTHER_ORG}/district_settings/access`), {
          widgetsOff: ['quiz'],
        })
      );
    }
  });
});

describe('test classes outside the operator district', () => {
  const TC = `organizations/${ORG_ID}/testClasses/mock-1`;
  it("refuses another district's own admin, reads and writes", async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), TC), { name: 'Mock' })
    );
    const db = signedIn('a1', ADMIN_EMAIL);
    await assertFails(getDoc(doc(db, TC)));
    await assertFails(
      getDocs(collection(db, `organizations/${ORG_ID}/testClasses`))
    );
    await assertFails(setDoc(doc(db, TC), { name: 'Mine' }));
    await assertFails(deleteDoc(doc(db, TC)));
  });

  it('still lets a super admin read and write them', async () => {
    const db = signedIn('s1', SUPER_EMAIL);
    await assertSucceeds(setDoc(doc(db, TC), { name: 'Mock' }));
    await assertSucceeds(getDoc(doc(db, TC)));
  });
});
