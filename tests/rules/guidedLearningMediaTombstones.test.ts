import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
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
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const OWNER = 'teacher-uid';
const PATH = `users/${OWNER}/gl_media_tombstones/set1`;

let testEnv: RulesTestEnvironment;

const asOwner = () =>
  testEnv
    .authenticatedContext(OWNER, {
      email: 'teacher@example.com',
      email_verified: true,
    })
    .firestore();
const asOtherTeacher = () =>
  testEnv
    .authenticatedContext('other-uid', {
      email: 'other@example.com',
      email_verified: true,
    })
    .firestore();
const asAnonStudent = () =>
  testEnv.authenticatedContext('anon-student-uid').firestore();
const asSignedOut = () => testEnv.unauthenticatedContext().firestore();

const tombstone = {
  setId: 'set1',
  storagePaths: [`users/${OWNER}/hotspot_images/1-a.webp`],
  driveFileIds: ['drive-1'],
  assignmentIds: ['a1'],
  createdAt: 1,
};

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), PATH), tombstone)
  );
});

describe('gl_media_tombstones', () => {
  it('lets the owner read, list, write and delete', async () => {
    await assertSucceeds(getDoc(doc(asOwner(), PATH)));
    await assertSucceeds(
      getDocs(collection(asOwner(), `users/${OWNER}/gl_media_tombstones`))
    );
    await assertSucceeds(
      setDoc(doc(asOwner(), `users/${OWNER}/gl_media_tombstones/set2`), {
        ...tombstone,
        setId: 'set2',
      })
    );
    await assertSucceeds(deleteDoc(doc(asOwner(), PATH)));
  });

  it('denies other teachers, students and signed-out callers', async () => {
    for (const db of [asOtherTeacher(), asAnonStudent(), asSignedOut()]) {
      await assertFails(getDoc(doc(db, PATH)));
      await assertFails(
        getDocs(collection(db, `users/${OWNER}/gl_media_tombstones`))
      );
      await assertFails(setDoc(doc(db, PATH), tombstone));
      await assertFails(deleteDoc(doc(db, PATH)));
    }
  });
});
