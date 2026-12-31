import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'boss@example.com';
const LOG_PATH = 'app_signal_days/2026-12-30__error__teacher__abc';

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
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, LOG_PATH), { count: 3 });
  });
});

describe('app_signal_days', () => {
  it('lets an admin read the counts', async () => {
    await assertSucceeds(getDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH)));
  });

  it('keeps teachers out', async () => {
    await assertFails(
      getDoc(doc(signedIn('t1', 'teacher@example.com'), LOG_PATH))
    );
  });

  it('refuses client writes, even from an admin', async () => {
    await assertFails(
      setDoc(doc(signedIn('a1', ADMIN_EMAIL), LOG_PATH), { count: 0 })
    );
  });
});

describe('app_signal_days list', () => {
  it('lets an admin list the counts and keeps teachers from listing', async () => {
    await assertSucceeds(
      getDocs(collection(signedIn('a1', ADMIN_EMAIL), 'app_signal_days'))
    );
    await assertFails(
      getDocs(
        collection(signedIn('t1', 'teacher@example.com'), 'app_signal_days')
      )
    );
  });

  it('refuses a teacher creating a count doc', async () => {
    await assertFails(
      setDoc(
        doc(
          signedIn('t1', 'teacher@example.com'),
          'app_signal_days/2026-12-30__error__teacher__def'
        ),
        { count: 1 }
      )
    );
  });
});

describe('help search holding collections', () => {
  it.each(['help_search_pending', 'help_search_callers'])(
    'keeps everyone, admins included, out of %s',
    async (name) => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `${name}/abc`), { person: 'p1' });
      });
      const admin = signedIn('a1', ADMIN_EMAIL);
      await assertFails(getDoc(doc(admin, `${name}/abc`)));
      await assertFails(getDocs(collection(admin, name)));
      await assertFails(setDoc(doc(admin, `${name}/def`), { person: 'p1' }));
    }
  );
});
