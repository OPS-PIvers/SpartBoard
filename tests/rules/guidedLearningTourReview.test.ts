// Firestore security-rules regression for `/building_guided_learning/{setId}/review/{docId}` (LIVE_TOUR_CONSISTENT_START.md C9, C10):
// a live tour's notes for Claude and its last playtest name admins, so only admins of the set's district (or global admins) read or write them.
//
// Requires a running Firestore emulator — invoke via `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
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
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-gl-tour-review';
const ADMIN_EMAIL = 'admin@example.com';
const REVIEW = 'building_guided_learning/s1/review/current';
const ORONO_REVIEW = 'building_guided_learning/orono-set/review/current';
const LAKEVIEW_REVIEW = 'building_guided_learning/lakeview-set/review/current';
const ORONO_ADMIN = 'admin@orono.k12.mn.us';
const LAKEVIEW_ADMIN = 'admin@lakeview.k12.mn.us';
const LAKEVIEW_SUPER = 'super@lakeview.k12.mn.us';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext('admin-uid', {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = (uid = 'teacher-uid') =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@example.com`,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asAnonStudent = () =>
  testEnv
    .authenticatedContext('anon-student-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const asStudentRole = () =>
  testEnv
    .authenticatedContext('sso-student-uid', {
      email: 'kid@example.com',
      email_verified: true,
      studentRole: true,
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const asDistrictAdmin = (email: string, orgId: string) =>
  testEnv
    .authenticatedContext(`${orgId}-admin-uid`, {
      email,
      email_verified: true,
      orgId,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asOronoAdmin = () => asDistrictAdmin(ORONO_ADMIN, 'orono');
const asLakeviewAdmin = () => asDistrictAdmin(LAKEVIEW_ADMIN, 'lakeview');
const asSignedOut = () => testEnv.unauthenticatedContext().firestore();

const review = {
  tourNote: { text: 'Shorter steps', by: ADMIN_EMAIL, at: 1 },
  stepNotes: { a: { text: 'Wrong button', by: ADMIN_EMAIL, at: 1 } },
};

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
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, REVIEW), review);
    for (const [email, orgId] of [
      [ORONO_ADMIN, 'orono'],
      [LAKEVIEW_ADMIN, 'lakeview'],
    ])
      await setDoc(doc(db, `admins/${email}`), {
        source: 'organizationMembersSync',
        orgId,
        roleId: 'domain_admin',
      });
    await setDoc(doc(db, 'building_guided_learning/orono-set'), { title: 'O' });
    await setDoc(doc(db, 'building_guided_learning/lakeview-set'), {
      title: 'L',
      orgId: 'lakeview',
    });
    await setDoc(doc(db, ORONO_REVIEW), review);
    await setDoc(doc(db, LAKEVIEW_REVIEW), review);
  });
});

describe('live tour review doc', () => {
  it('lets an admin read and write it', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), REVIEW)));
    await assertSucceeds(setDoc(doc(asAdmin(), REVIEW), review));
    await assertSucceeds(deleteDoc(doc(asAdmin(), REVIEW)));
  });

  it('keeps teachers, students and signed-out users out', async () => {
    for (const db of [
      asTeacher(),
      asAnonStudent(),
      asStudentRole(),
      asSignedOut(),
    ]) {
      await assertFails(getDoc(doc(db, REVIEW)));
      await assertFails(
        getDocs(collection(db, 'building_guided_learning/s1/review'))
      );
      await assertFails(setDoc(doc(db, REVIEW), review));
    }
  });
});

describe("live tour review doc stays in its set's district", () => {
  it("lets each district's synced admin read and write its own set's notes", async () => {
    for (const [db, path] of [
      [asOronoAdmin(), ORONO_REVIEW],
      [asLakeviewAdmin(), LAKEVIEW_REVIEW],
    ] as const) {
      await assertSucceeds(getDoc(doc(db, path)));
      await assertSucceeds(setDoc(doc(db, path), review));
      await assertSucceeds(deleteDoc(doc(db, path)));
    }
  });

  it("refuses a synced admin on another district's notes", async () => {
    for (const [db, path] of [
      [asLakeviewAdmin(), ORONO_REVIEW],
      [asOronoAdmin(), LAKEVIEW_REVIEW],
    ] as const) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(setDoc(doc(db, path), review));
      await assertFails(deleteDoc(doc(db, path)));
    }
  });

  it("counts a missing set as Orono's", async () => {
    await assertSucceeds(getDoc(doc(asOronoAdmin(), REVIEW)));
    await assertFails(getDoc(doc(asLakeviewAdmin(), REVIEW)));
    const nope = 'building_guided_learning/nope/review/current';
    await assertFails(setDoc(doc(asLakeviewAdmin(), nope), review));
    await assertSucceeds(setDoc(doc(asOronoAdmin(), nope), review));
  });

  it("refuses a synced Lakeview super admin on Orono's notes", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), `admins/${LAKEVIEW_SUPER}`), {
        source: 'organizationMembersSync',
        roleId: 'super_admin',
        orgId: 'lakeview',
      });
    });
    const db = asDistrictAdmin(LAKEVIEW_SUPER, 'lakeview');
    await assertSucceeds(getDoc(doc(db, LAKEVIEW_REVIEW)));
    await assertFails(getDoc(doc(db, ORONO_REVIEW)));
    await assertFails(setDoc(doc(db, ORONO_REVIEW), review));
  });

  it('lets a global admin reach every district', async () => {
    const db = testEnv
      .authenticatedContext('admin-uid', {
        email: ADMIN_EMAIL,
        email_verified: true,
        orgId: 'lakeview',
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    for (const path of [ORONO_REVIEW, LAKEVIEW_REVIEW, REVIEW]) {
      await assertSucceeds(getDoc(doc(db, path)));
      await assertSucceeds(setDoc(doc(db, path), review));
    }
  });
});
