import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, doc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ORG_ID = 'orono';

const ROLE_SUPER_EMAIL = 'role.super@orono.k12.mn.us';
const TEACHER_EMAIL = 'plain.teacher@orono.k12.mn.us';
const LEGACY_EMAIL = 'legacy.only@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

const asRoleSuper = () =>
  testEnv
    .authenticatedContext('role-super-uid', {
      email: ROLE_SUPER_EMAIL,
      email_verified: true,
    })
    .firestore();

const asTeacher = () =>
  testEnv
    .authenticatedContext('teacher-uid', {
      email: TEACHER_EMAIL,
      email_verified: true,
    })
    .firestore();

const asLegacy = () =>
  testEnv
    .authenticatedContext('legacy-uid', {
      email: LEGACY_EMAIL,
      email_verified: true,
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
    await setDoc(
      doc(db, `organizations/${ORG_ID}/members/${ROLE_SUPER_EMAIL}`),
      {
        email: ROLE_SUPER_EMAIL,
        orgId: ORG_ID,
        roleId: 'super_admin',
        buildingIds: [],
        status: 'active',
      }
    );
    await setDoc(doc(db, `organizations/${ORG_ID}/members/${TEACHER_EMAIL}`), {
      email: TEACHER_EMAIL,
      orgId: ORG_ID,
      roleId: 'teacher',
      buildingIds: ['high'],
      status: 'active',
    });
    await setDoc(doc(db, 'admin_settings/user_roles'), {
      superAdmins: [LEGACY_EMAIL],
    });
  });
});

describe('super admin via member roleId only', () => {
  const userRoles = { superAdmins: [] };

  it('member with roleId super_admin can write user_roles (super-admin-only)', async () => {
    await assertSucceeds(
      setDoc(doc(asRoleSuper(), 'admin_settings/user_roles'), userRoles)
    );
  });

  it('member with roleId super_admin can read any org', async () => {
    await assertSucceeds(getDoc(doc(asRoleSuper(), `organizations/${ORG_ID}`)));
  });

  it('plain teacher member is NOT granted super-admin access (user_roles write denied)', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), 'admin_settings/user_roles'), userRoles)
    );
  });

  it('an address only on the retired legacy list is NOT a super admin', async () => {
    await assertFails(
      setDoc(doc(asLegacy(), 'admin_settings/user_roles'), userRoles)
    );
    await assertFails(getDoc(doc(asLegacy(), `organizations/${ORG_ID}`)));
  });
});
