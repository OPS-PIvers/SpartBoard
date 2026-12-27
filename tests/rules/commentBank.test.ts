import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, getDoc, doc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid-1';
const OTHER_UID = 'teacher-uid-2';

let testEnv: RulesTestEnvironment;

const as = (
  uid: string,
  claims: {
    email: string;
    studentRole: boolean;
    provider: 'google.com' | 'custom';
  }
) =>
  testEnv
    .authenticatedContext(uid, {
      email: claims.email,
      studentRole: claims.studentRole,
      classIds: [],
      firebase: { sign_in_provider: claims.provider },
    })
    .firestore();

const teacher = () =>
  as(TEACHER_UID, {
    email: 'teacher@school.edu',
    studentRole: false,
    provider: 'google.com',
  });
const otherTeacher = () =>
  as(OTHER_UID, {
    email: 'other@school.edu',
    studentRole: false,
    provider: 'google.com',
  });
const studentRoleSelf = () =>
  as(TEACHER_UID, { email: '', studentRole: true, provider: 'custom' });

const bankPath = `users/${TEACHER_UID}/comment_bank/bank`;
const bank = {
  groups: [{ id: 'g1', name: 'Writing' }],
  items: [{ id: 'a', name: 'Passive voice', groupId: 'g1' }],
};

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
});

describe('/users/{uid}/comment_bank', () => {
  it('lets the teacher write and read their own bank', async () => {
    await assertSucceeds(setDoc(doc(teacher(), bankPath), bank));
    await assertSucceeds(getDoc(doc(teacher(), bankPath)));
  });

  it("keeps other teachers out of a teacher's bank", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), bankPath), bank);
    });
    await assertFails(getDoc(doc(otherTeacher(), bankPath)));
    await assertFails(setDoc(doc(otherTeacher(), bankPath), bank));
  });

  it('refuses a student token, even on its own uid', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), bankPath), bank);
    });
    await assertFails(getDoc(doc(studentRoleSelf(), bankPath)));
    await assertFails(setDoc(doc(studentRoleSelf(), bankPath), bank));
  });

  it('refuses a signed-out reader and writer', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), bankPath), bank);
    });
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, bankPath)));
    await assertFails(setDoc(doc(anon, bankPath), bank));
  });
});
