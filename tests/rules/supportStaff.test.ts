// Support staff collections are function-only (docs/plans/SUPPORT_STAFF.md S21): no client reads or writes. Run via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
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
import { SUPPORT_STAFF_COLLECTIONS } from '@/utils/supportStaff/contract';

const PROJECT_ID = 'spartboard-support-staff';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asStaff = () =>
  testEnv
    .authenticatedContext('staff-uid', {
      email: 'pat.staff@orono.k12.mn.us',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asStudent = () =>
  testEnv
    .authenticatedContext('student-uid', {
      studentRole: true,
      classIds: ['c1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    for (const name of SUPPORT_STAFF_COLLECTIONS) {
      await setDoc(doc(ctx.firestore(), name, 'd1'), {
        staffEmail: 'pat.staff@orono.k12.mn.us',
        teacherUid: 'staff-uid',
        schoolYear: '2026-27',
      });
    }
  });
});

describe('support staff collections', () => {
  for (const name of SUPPORT_STAFF_COLLECTIONS) {
    it(`${name}: staff and students can't read`, async () => {
      for (const db of [asStaff(), asStudent()]) {
        await assertFails(getDoc(doc(db, name, 'd1')));
        await assertFails(getDocs(collection(db, name)));
      }
    });

    it(`${name}: staff and students can't write`, async () => {
      for (const db of [asStaff(), asStudent()]) {
        await assertFails(setDoc(doc(db, name, 'd2'), { schoolYear: 'x' }));
        await assertFails(setDoc(doc(db, name, 'd1'), { schoolYear: 'x' }));
        await assertFails(deleteDoc(doc(db, name, 'd1')));
      }
    });
  }
});

// S10 org setting: admins read it; only the district callable or a super admin writes it.
describe('admin_settings/support_staff', () => {
  const asAdmin = (uid: string, email: string) =>
    testEnv
      .authenticatedContext(uid, {
        email,
        email_verified: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'admins', 'building.admin@orono.k12.mn.us'), {
        roleId: 'building_admin',
        orgId: 'orono',
      });
      await setDoc(doc(db, 'admins', 'super@orono.k12.mn.us'), {});
      await setDoc(
        doc(db, 'organizations/orono/members', 'super@orono.k12.mn.us'),
        { roleId: 'super_admin', status: 'active' }
      );
      await setDoc(doc(db, 'admin_settings', 'support_staff'), {
        teacherNotice: 'approval',
      });
    });
  });

  it('a building admin reads it but cannot change it', async () => {
    const db = asAdmin('ba-uid', 'building.admin@orono.k12.mn.us');
    await assertSucceeds(getDoc(doc(db, 'admin_settings', 'support_staff')));
    await assertFails(
      setDoc(doc(db, 'admin_settings', 'support_staff'), {
        teacherNotice: 'silent',
      })
    );
  });

  it('staff and students neither read nor write it', async () => {
    for (const db of [asStaff(), asStudent()]) {
      await assertFails(getDoc(doc(db, 'admin_settings', 'support_staff')));
      await assertFails(
        setDoc(doc(db, 'admin_settings', 'support_staff'), {
          teacherNotice: 'silent',
        })
      );
    }
  });

  it('a super admin can still write it', async () => {
    const db = asAdmin('sa-uid', 'super@orono.k12.mn.us');
    await assertSucceeds(
      setDoc(doc(db, 'admin_settings', 'support_staff'), {
        teacherNotice: 'notice',
      })
    );
  });
});
