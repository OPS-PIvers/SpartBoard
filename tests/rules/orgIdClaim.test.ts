// Rules tests for the orgId sign-in claim: it grants nothing on its own, so a fake second district stays out of Orono and vice versa.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, getDocs, collection, doc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-org-id-claim-rules-test';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

const ORONO = 'orono';
const OTHER = 'district2';
const ORONO_EMAIL = 'teacher@orono.k12.mn.us';
const OTHER_EMAIL = 'teacher@district2.example.org';

let testEnv: RulesTestEnvironment;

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
    for (const [orgId, email, domain] of [
      [ORONO, ORONO_EMAIL, '@orono.k12.mn.us'],
      [OTHER, OTHER_EMAIL, '@district2.example.org'],
    ]) {
      await setDoc(doc(db, `organizations/${orgId}`), {
        id: orgId,
        name: orgId,
      });
      await setDoc(doc(db, `organizations/${orgId}/members/${email}`), {
        email,
        orgId,
        roleId: 'teacher',
        status: 'active',
        buildingIds: [],
      });
      await setDoc(doc(db, `organizations/${orgId}/domains/primary`), {
        id: 'primary',
        orgId,
        domain,
        status: 'verified',
      });
    }
  });
});

const as = (uid: string, email: string, orgId?: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      ...(orgId ? { orgId } : {}),
    })
    .firestore();
// A claim naming Orono on a non-Orono address: the server never mints this, and the rules must not trust it.
const asForged = () => as('forged-uid', OTHER_EMAIL, ORONO);

// Each case runs with and without the claim: the outcome must not change.
describe.each([
  ['with the orgId claim', true],
  ['without the orgId claim', false],
])('%s', (_label, withClaim) => {
  const asOrono = () =>
    as('orono-uid', ORONO_EMAIL, withClaim ? ORONO : undefined);
  const asOther = () =>
    as('other-uid', OTHER_EMAIL, withClaim ? OTHER : undefined);

  describe('orgId claim: Orono teacher (unchanged)', () => {
    it('reads its own org, members and domains', async () => {
      const db = asOrono();
      await assertSucceeds(getDoc(doc(db, `organizations/${ORONO}`)));
      await assertSucceeds(
        getDoc(doc(db, `organizations/${ORONO}/members/${ORONO_EMAIL}`))
      );
      await assertSucceeds(
        getDocs(collection(db, `organizations/${ORONO}/domains`))
      );
    });

    it('cannot read or write the second district', async () => {
      const db = asOrono();
      await assertFails(getDoc(doc(db, `organizations/${OTHER}`)));
      await assertFails(
        getDoc(doc(db, `organizations/${OTHER}/members/${OTHER_EMAIL}`))
      );
      await assertFails(
        setDoc(doc(db, `organizations/${OTHER}/members/${ORONO_EMAIL}`), {
          email: ORONO_EMAIL,
          orgId: OTHER,
          roleId: 'domain_admin',
          status: 'active',
        })
      );
    });

    it('still writes its own user data', async () => {
      await assertSucceeds(
        setDoc(doc(asOrono(), 'users/orono-uid/dashboards/d1'), { name: 'B' })
      );
    });
  });

  describe('orgId claim: second-district teacher', () => {
    it('reads its own org and member doc', async () => {
      const db = asOther();
      await assertSucceeds(getDoc(doc(db, `organizations/${OTHER}`)));
      await assertSucceeds(
        getDoc(doc(db, `organizations/${OTHER}/members/${OTHER_EMAIL}`))
      );
    });

    it('cannot read Orono', async () => {
      const db = asOther();
      await assertFails(getDoc(doc(db, `organizations/${ORONO}`)));
      await assertFails(
        getDoc(doc(db, `organizations/${ORONO}/members/${ORONO_EMAIL}`))
      );
      await assertFails(
        getDocs(collection(db, `organizations/${ORONO}/domains`))
      );
    });

    it('cannot write Orono or raise its own role', async () => {
      const db = asOther();
      await assertFails(
        setDoc(doc(db, `organizations/${ORONO}/members/${OTHER_EMAIL}`), {
          email: OTHER_EMAIL,
          orgId: ORONO,
          roleId: 'teacher',
          status: 'active',
        })
      );
      await assertFails(
        setDoc(doc(db, `organizations/${OTHER}/members/${OTHER_EMAIL}`), {
          email: OTHER_EMAIL,
          orgId: OTHER,
          roleId: 'domain_admin',
          status: 'active',
          buildingIds: [],
        })
      );
      await assertFails(
        setDoc(doc(db, `organizations/${ORONO}/domains/evil`), {
          id: 'evil',
          orgId: ORONO,
          domain: '@district2.example.org',
          status: 'verified',
        })
      );
    });
  });
});

describe('orgId claim alone grants nothing', () => {
  it('an orono claim on a non-Orono address cannot read or write Orono', async () => {
    const db = asForged();
    await assertFails(getDoc(doc(db, `organizations/${ORONO}`)));
    await assertFails(
      getDoc(doc(db, `organizations/${ORONO}/members/${ORONO_EMAIL}`))
    );
    await assertFails(
      setDoc(doc(db, `organizations/${ORONO}/members/${OTHER_EMAIL}`), {
        email: OTHER_EMAIL,
        orgId: ORONO,
        roleId: 'teacher',
        status: 'active',
      })
    );
  });
});

describe('a mismatched claim changes nothing', () => {
  it('an Orono address with a district2 claim still reads Orono and not district2', async () => {
    const db = as('orono-uid', ORONO_EMAIL, OTHER);
    await assertSucceeds(getDoc(doc(db, `organizations/${ORONO}`)));
    await assertFails(getDoc(doc(db, `organizations/${OTHER}`)));
    await assertFails(
      getDoc(doc(db, `organizations/${OTHER}/members/${OTHER_EMAIL}`))
    );
  });
});
