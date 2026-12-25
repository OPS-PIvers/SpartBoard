import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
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
