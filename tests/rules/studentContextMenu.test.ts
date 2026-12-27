import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { setDoc, updateDoc, getDoc, deleteDoc, doc } from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'teacher-uid-1';
const ADMIN_UID = 'admin-uid-1';
const ADMIN_EMAIL = 'admin@school.edu';
const STUDENT_UID = 'student-uid-1';
const ANON_UID = 'anon-pin-uid';

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: 'teacher@school.edu',
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudentRole = () =>
  testEnv
    .authenticatedContext(STUDENT_UID, {
      email: '',
      studentRole: true,
      classIds: ['class-A'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asAnonStudent = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      email: '',
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asUnauth = () => testEnv.unauthenticatedContext().firestore();

const SETTINGS_PATHS = [
  'admin_settings/student_context_menu',
  'admin_settings/student_grammarly',
];

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), {
      role: 'admin',
    });
    for (const path of SETTINGS_PATHS) {
      await setDoc(doc(ctx.firestore(), path), { enabled: true });
    }
  });
});

describe.each(['admin_settings/student_grammarly'])(
  '/%s — reads',
  (settingsPath) => {
    it('lets an ordinary teacher read the switch', async () => {
      await assertSucceeds(getDoc(doc(asTeacher(), settingsPath)));
    });

    it('lets an admin read the switch', async () => {
      await assertSucceeds(getDoc(doc(asAdmin(), settingsPath)));
    });

    it('lets a signed-in student read it, like every other rollout switch', async () => {
      await assertSucceeds(getDoc(doc(asStudentRole(), settingsPath)));
      await assertSucceeds(getDoc(doc(asAnonStudent(), settingsPath)));
    });

    it('denies an unauthenticated read', async () => {
      await assertFails(getDoc(doc(asUnauth(), settingsPath)));
    });
  }
);

describe('/admin_settings/student_context_menu — retired, admin-only reads', () => {
  const retiredPath = 'admin_settings/student_context_menu';

  it('denies teacher and student reads', async () => {
    await assertFails(getDoc(doc(asTeacher(), retiredPath)));
    await assertFails(getDoc(doc(asStudentRole(), retiredPath)));
    await assertFails(getDoc(doc(asAnonStudent(), retiredPath)));
    await assertFails(getDoc(doc(asUnauth(), retiredPath)));
  });

  it('lets an admin read it', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), retiredPath)));
  });
});

describe.each(SETTINGS_PATHS)('/%s — writes', (settingsPath) => {
  it('lets an admin flip it', async () => {
    await assertSucceeds(
      setDoc(doc(asAdmin(), settingsPath), { enabled: true })
    );
    await assertSucceeds(
      updateDoc(doc(asAdmin(), settingsPath), { enabled: false })
    );
  });

  it('denies a teacher flipping it', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), settingsPath), { enabled: true })
    );
    await assertFails(
      updateDoc(doc(asTeacher(), settingsPath), { enabled: true })
    );
    await assertFails(deleteDoc(doc(asTeacher(), settingsPath)));
  });

  it('denies a student and an unauthenticated write', async () => {
    await assertFails(
      setDoc(doc(asStudentRole(), settingsPath), { enabled: true })
    );
    await assertFails(
      setDoc(doc(asAnonStudent(), settingsPath), { enabled: true })
    );
    await assertFails(setDoc(doc(asUnauth(), settingsPath), { enabled: true }));
  });
});
