// Firestore security-rules regression for the per-district usage ledger (functions/src/districtUsage.ts).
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
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-district-usage';
const SITE_ADMIN = 'boss@orono.k12.mn.us';
const ORONO_TEACHER = 'teacher@orono.k12.mn.us';
const B_ADMIN = 'admin@district-b.example.org';
const B_TEACHER = 'teacher@district-b.example.org';
const ORONO_DAY = 'district_usage/orono/days/2026-12-11';
const B_DAY = 'district_usage/district-b/days/2026-12-11';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const signedIn = (uid: string, email: string, orgId?: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...(orgId ? { orgId } : {}),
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
    await setDoc(doc(db, `admins/${SITE_ADMIN}`), {});
    await setDoc(doc(db, 'organizations/district-b'), {
      plan: 'expanded',
      aiEnabled: false,
    });
    await setDoc(doc(db, `organizations/district-b/members/${B_ADMIN}`), {
      email: B_ADMIN,
      orgId: 'district-b',
      roleId: 'domain_admin',
      status: 'active',
    });
    await setDoc(doc(db, `organizations/district-b/members/${B_TEACHER}`), {
      email: B_TEACHER,
      orgId: 'district-b',
      roleId: 'teacher',
      status: 'active',
    });
    await setDoc(doc(db, ORONO_DAY), { orgId: 'orono', totalCostMicros: 5 });
    await setDoc(doc(db, B_DAY), { orgId: 'district-b', totalCostMicros: 7 });
  });
});

describe('district_usage', () => {
  const callers = () => [
    signedIn('t1', ORONO_TEACHER),
    signedIn('b1', B_TEACHER, 'district-b'),
    signedIn('b2', B_ADMIN, 'district-b'),
    signedIn('a1', SITE_ADMIN),
  ];

  it("no client reads any district's ledger, its own included", async () => {
    for (const db of callers()) {
      await assertFails(getDoc(doc(db, ORONO_DAY)));
      await assertFails(getDoc(doc(db, B_DAY)));
      await assertFails(
        getDocs(collection(db, 'district_usage/district-b/days'))
      );
    }
  });

  it('no client writes a ledger day, so a district cannot lower its own bill', async () => {
    for (const db of callers()) {
      await assertFails(setDoc(doc(db, B_DAY), { totalCostMicros: 0 }));
      await assertFails(
        setDoc(doc(db, 'district_usage/district-b/days/2026-12-12'), {
          totalCostMicros: 0,
        })
      );
      await assertFails(setDoc(doc(db, ORONO_DAY), { totalCostMicros: 0 }));
    }
  });

  it("a second district's admin cannot change its own plan or AI add-on", async () => {
    await assertFails(
      setDoc(
        doc(signedIn('b2', B_ADMIN, 'district-b'), 'organizations/district-b'),
        { plan: 'full', aiEnabled: true },
        { merge: true }
      )
    );
  });

  it("a second district's teacher reads its own package but not another district's", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'organizations/orono'), {
        plan: 'full',
      });
    });
    const b = signedIn('b1', B_TEACHER, 'district-b');
    await assertSucceeds(getDoc(doc(b, 'organizations/district-b')));
    await assertFails(getDoc(doc(b, 'organizations/orono')));
    await assertFails(
      getDoc(doc(signedIn('t1', ORONO_TEACHER), 'organizations/district-b'))
    );
  });
});
