import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const UID = 'roster-owner';
const ROSTER = `users/${UID}/rosters/r1`;

let testEnv: RulesTestEnvironment;

const teacherToken: TokenOptions = {
  email: `${UID}@example.com`,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
};
const asTeacher = () =>
  testEnv.authenticatedContext(UID, teacherToken).firestore();
const asStudentRole = () =>
  testEnv
    .authenticatedContext(UID, {
      studentRole: true,
      classIds: ['CL1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const asAnonymous = () =>
  testEnv
    .authenticatedContext(UID, { firebase: { sign_in_provider: 'anonymous' } })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('users/{uid}/rosters writers', () => {
  it('lets a teacher create, update, read and delete their own roster', async () => {
    const ref = doc(asTeacher(), ROSTER);
    await assertSucceeds(
      setDoc(ref, { name: 'Period 1', classlinkClassId: 'CL1' })
    );
    await assertSucceeds(updateDoc(ref, { name: 'Period 2' }));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(deleteDoc(ref));
  });

  it('denies an anonymous user a roster under its own uid', async () => {
    await assertFails(
      setDoc(doc(asAnonymous(), ROSTER), { classlinkClassId: 'CL1' })
    );
  });

  it('denies a studentRole token a roster under its own uid', async () => {
    await assertFails(
      setDoc(doc(asStudentRole(), ROSTER), { classlinkClassId: 'CL1' })
    );
  });

  it('denies an anonymous or studentRole owner an update to an existing roster', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ROSTER), { name: 'Old' });
    });
    await assertFails(
      updateDoc(doc(asAnonymous(), ROSTER), { classlinkClassId: 'CL1' })
    );
    await assertFails(
      updateDoc(doc(asStudentRole(), ROSTER), { classlinkClassId: 'CL1' })
    );
  });

  it('lets a teacher save a local roster with no classlinkClassId', async () => {
    await assertSucceeds(setDoc(doc(asTeacher(), ROSTER), { name: 'Local' }));
  });

  it('denies a classlinkClassId that is not a non-empty string', async () => {
    for (const bad of [true, 42, { m: 1 }, ['CL1'], '', null]) {
      await assertFails(
        setDoc(doc(asTeacher(), ROSTER), { name: 'X', classlinkClassId: bad })
      );
    }
  });

  it('denies an update that changes classlinkClassId to a non-string', async () => {
    const ref = doc(asTeacher(), ROSTER);
    await assertSucceeds(setDoc(ref, { name: 'P1', classlinkClassId: 'CL1' }));
    await assertFails(updateDoc(ref, { classlinkClassId: true }));
  });

  it('lets a teacher delete a roster that already holds a junk classlinkClassId', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), ROSTER), { classlinkClassId: true });
    });
    await assertSucceeds(deleteDoc(doc(asTeacher(), ROSTER)));
  });
});
