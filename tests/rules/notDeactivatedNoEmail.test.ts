// notDeactivated() reads the member doc through a let: a token with no or an empty email claim still passes it.
//
// Requires a running Firestore emulator. Invoke via:
//   pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-not-deactivated-no-email';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

describe('notDeactivated() without an email claim', () => {
  it('lets an anonymous token with no email read its own roster', async () => {
    const db = testEnv
      .authenticatedContext('anon-uid', {
        firebase: { sign_in_provider: 'anonymous' },
      })
      .firestore();
    await assertSucceeds(getDoc(doc(db, 'users/anon-uid/rosters/r1')));
  });

  it('lets a token with an empty email read its own roster', async () => {
    const db = testEnv
      .authenticatedContext('empty-uid', {
        email: '',
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertSucceeds(getDoc(doc(db, 'users/empty-uid/rosters/r1')));
  });

  it('still locks out a deactivated-claim token with no email', async () => {
    const db = testEnv
      .authenticatedContext('gone-uid', {
        deactivated: true,
        firebase: { sign_in_provider: 'google.com' },
      })
      .firestore();
    await assertFails(getDoc(doc(db, 'users/gone-uid/rosters/r1')));
  });
});
