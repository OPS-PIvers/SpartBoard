import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, serverTimestamp, doc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

let testEnv: RulesTestEnvironment;

const asUser = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('/server_time_probe/{uid}', () => {
  it('lets a user write their own probe doc', async () => {
    const db = asUser('user-a');
    await assertSucceeds(
      setDoc(doc(db, 'server_time_probe', 'user-a'), { at: serverTimestamp() })
    );
  });

  it('lets a user read their own probe doc', async () => {
    const db = asUser('user-a');
    await setDoc(doc(db, 'server_time_probe', 'user-a'), {
      at: serverTimestamp(),
    });
    await assertSucceeds(getDoc(doc(db, 'server_time_probe', 'user-a')));
  });

  it("rejects writing another user's probe doc", async () => {
    const db = asUser('user-a');
    await assertFails(
      setDoc(doc(db, 'server_time_probe', 'user-b'), { at: serverTimestamp() })
    );
  });

  it("rejects reading another user's probe doc", async () => {
    const owner = asUser('user-b');
    await setDoc(doc(owner, 'server_time_probe', 'user-b'), {
      at: serverTimestamp(),
    });
    const db = asUser('user-a');
    await assertFails(getDoc(doc(db, 'server_time_probe', 'user-b')));
  });

  it('rejects an unauthenticated write', async () => {
    const db = asUnauth();
    await assertFails(
      setDoc(doc(db, 'server_time_probe', 'user-a'), { at: serverTimestamp() })
    );
  });

  it('rejects a write with an extra field beyond `at`', async () => {
    const db = asUser('user-a');
    await assertFails(
      setDoc(doc(db, 'server_time_probe', 'user-a'), {
        at: serverTimestamp(),
        extra: 'nope',
      })
    );
  });

  it('rejects a write where `at` is not server-stamped', async () => {
    const db = asUser('user-a');
    await assertFails(
      setDoc(doc(db, 'server_time_probe', 'user-a'), { at: Date.now() })
    );
  });

  it('rejects a write missing `at` entirely', async () => {
    const db = asUser('user-a');
    await assertFails(setDoc(doc(db, 'server_time_probe', 'user-a'), {}));
  });
});
