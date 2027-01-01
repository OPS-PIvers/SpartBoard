import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'admin@example.com';
const QUEUE = 'tour_anchor_queue';
const BATCHES = 'tour_anchor_batches';
const FP = 'a'.repeat(40);

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext('admin-uid', {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = () =>
  testEnv
    .authenticatedContext('teacher-uid', {
      email: 'teacher@example.com',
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
const asSignedOut = () => testEnv.unauthenticatedContext().firestore();

const item = {
  fingerprint: FP,
  status: 'open',
  pathname: '/',
  ancestors: [{ tag: 'button' }],
  htmlExcerpt: '<button>Go</button>',
  occurrences: [{ setId: 's1', stepId: 'st1' }],
};
const batch = { setId: 's1', fingerprints: [FP], createdAt: 1 };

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
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(db, `${QUEUE}/${FP}`), item);
    await setDoc(doc(db, `${BATCHES}/b1`), batch);
  });
});

describe('tour_anchor_queue and tour_anchor_batches', () => {
  it('lets an admin read, write and delete both', async () => {
    const db = asAdmin();
    await assertSucceeds(getDoc(doc(db, `${QUEUE}/${FP}`)));
    await assertSucceeds(getDocs(collection(db, QUEUE)));
    await assertSucceeds(
      updateDoc(doc(db, `${QUEUE}/${FP}`), { updatedAt: serverTimestamp() })
    );
    await assertSucceeds(setDoc(doc(db, `${BATCHES}/b2`), batch));
    await assertSucceeds(getDoc(doc(db, `${BATCHES}/b1`)));
    await assertSucceeds(deleteDoc(doc(db, `${BATCHES}/b1`)));
  });

  it('denies teachers, students and signed-out users', async () => {
    for (const db of [asTeacher(), asAnonStudent(), asSignedOut()]) {
      await assertFails(getDoc(doc(db, `${QUEUE}/${FP}`)));
      await assertFails(getDocs(collection(db, QUEUE)));
      await assertFails(setDoc(doc(db, `${QUEUE}/${'b'.repeat(40)}`), item));
      await assertFails(
        updateDoc(doc(db, `${QUEUE}/${FP}`), { status: 'rebound' })
      );
      await assertFails(getDoc(doc(db, `${BATCHES}/b1`)));
      await assertFails(setDoc(doc(db, `${BATCHES}/b2`), batch));
    }
  });
});

describe('tour_anchor_queue status', () => {
  const NEW_FP = 'c'.repeat(40);
  const STATUSES = ['open', 'pr-open', 'mapped', 'rebound', 'needs-human'];
  const seedStatus = (status: string) =>
    testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), `${QUEUE}/${FP}`), { ...item, status })
    );
  const move = (status: unknown) =>
    updateDoc(doc(asAdmin(), `${QUEUE}/${FP}`), {
      status,
      updatedAt: serverTimestamp(),
    });

  it('lets a recording queue a new control as open only', async () => {
    const ref = doc(asAdmin(), `${QUEUE}/${NEW_FP}`);
    const { status: _status, ...noStatus } = item;
    const queued = {
      ...noStatus,
      fingerprint: NEW_FP,
      occurrences: arrayUnion({ setId: 's1', stepId: 'st1' }),
      updatedAt: serverTimestamp(),
      firstSeenAt: serverTimestamp(),
    };
    await assertFails(setDoc(ref, queued, { merge: true }));
    for (const status of [...STATUSES.slice(1), 'done', null])
      await assertFails(setDoc(ref, { ...queued, status }, { merge: true }));
    await assertSucceeds(
      setDoc(ref, { ...queued, status: 'open' }, { merge: true })
    );
  });

  it('lets a recording and a removed step edit a control in any status', async () => {
    const { status: _status, ...context } = item;
    const ref = doc(asAdmin(), `${QUEUE}/${FP}`);
    for (const status of STATUSES) {
      await seedStatus(status);
      await assertSucceeds(
        setDoc(
          ref,
          {
            ...context,
            occurrences: arrayUnion({ setId: 's2', stepId: 'st2' }),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        )
      );
      await assertSucceeds(
        updateDoc(ref, {
          occurrences: arrayRemove({ setId: 's2', stepId: 'st2' }),
          updatedAt: serverTimestamp(),
        })
      );
    }
  });

  it('lets a control move to rebound only after a pull request tagged it', async () => {
    for (const status of ['pr-open', 'mapped', 'rebound']) {
      await seedStatus(status);
      await assertSucceeds(move('rebound'));
    }
    for (const status of ['open', 'needs-human']) {
      await seedStatus(status);
      await assertFails(move('rebound'));
    }
  });

  it('refuses every other status change', async () => {
    for (const from of STATUSES) {
      await seedStatus(from);
      for (const to of [...STATUSES, 'done', null])
        if (to !== from && to !== 'rebound') await assertFails(move(to));
    }
  });

  it('lets an admin dismiss only a control that needs a person', async () => {
    const ref = doc(asAdmin(), `${QUEUE}/${FP}`);
    for (const status of STATUSES.filter((s) => s !== 'needs-human')) {
      await seedStatus(status);
      await assertFails(deleteDoc(ref));
    }
    await seedStatus('needs-human');
    await assertFails(deleteDoc(doc(asTeacher(), `${QUEUE}/${FP}`)));
    await assertSucceeds(deleteDoc(ref));
  });
});
