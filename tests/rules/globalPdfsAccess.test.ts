import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type RulesTestContext,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

const PROJECT_ID = 'demo-spartboard-rules';
const ADMIN_EMAIL = 'admin@orono.k12.mn.us';
const ADMIN_ONLY_EMAIL = 'admin.only@orono.k12.mn.us';
const TEACHER_EMAIL = 'teacher@orono.k12.mn.us';
const STUDENT_EMAIL = 'student@orono.k12.mn.us';
const INACTIVE_EMAIL = 'gone@orono.k12.mn.us';
const OUTSIDE_EMAIL = 'teacher@noorg.example.com';
const SEEDED_PDF = 'global_pdfs/1-guide.pdf';

const FIRESTORE_RULES = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
const STORAGE_RULES = fileURLToPath(
  new URL('../../storage.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const hostPort = (envValue: string | undefined, fallbackPort: number) => {
  const [host, port] = envValue ? envValue.split(':') : [];
  return {
    host: host || '127.0.0.1',
    port: port ? Number(port) : fallbackPort,
  };
};

const google = (email: string, extra: TokenOptions = {}): TokenOptions => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
  ...extra,
});

const asAdmin = () =>
  testEnv.authenticatedContext('admin-uid', google(ADMIN_EMAIL));
const asAdminWithoutMemberDoc = () =>
  testEnv.authenticatedContext('admin-only-uid', google(ADMIN_ONLY_EMAIL));
const asTeacher = () =>
  testEnv.authenticatedContext('teacher-uid', google(TEACHER_EMAIL));
const asStudentSso = () =>
  testEnv.authenticatedContext(
    'student-uid',
    google(STUDENT_EMAIL, { studentRole: true })
  );
const asStudentMember = () =>
  testEnv.authenticatedContext('student-member-uid', google(STUDENT_EMAIL));
const asInactive = () =>
  testEnv.authenticatedContext('inactive-uid', google(INACTIVE_EMAIL));
const asOutsideTeacher = () =>
  testEnv.authenticatedContext('outside-uid', google(OUTSIDE_EMAIL));
const asAnonStudent = () =>
  testEnv.authenticatedContext('anon-uid', {
    firebase: { sign_in_provider: 'anonymous' },
  });
const asSignedOut = () => testEnv.unauthenticatedContext();

const nonReaders: Array<[string, () => RulesTestContext]> = [
  ['a student signed in with their district account', asStudentSso],
  ['a student whose member doc has the student role', asStudentMember],
  ['an inactive staff member', asInactive],
  ['a teacher outside the district', asOutsideTeacher],
  ['an anonymous PIN student', asAnonStudent],
  ['someone signed out', asSignedOut],
];

const pdfBytes = new Uint8Array(64);
const upload = (ctx: RulesTestContext, path: string) =>
  uploadBytes(ref(ctx.storage(), path), pdfBytes, {
    contentType: 'application/pdf',
  });

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(FIRESTORE_RULES, 'utf8'),
      ...hostPort(process.env.FIRESTORE_EMULATOR_HOST, 8080),
    },
    storage: {
      rules: readFileSync(STORAGE_RULES, 'utf8'),
      ...hostPort(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 9199),
    },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
    await setDoc(doc(db, `admins/${ADMIN_ONLY_EMAIL}`), {});
    const members: Array<[string, string, string]> = [
      [ADMIN_EMAIL, 'domain_admin', 'active'],
      [TEACHER_EMAIL, 'teacher', 'active'],
      [STUDENT_EMAIL, 'student', 'active'],
      [INACTIVE_EMAIL, 'teacher', 'inactive'],
    ];
    for (const [email, roleId, status] of members) {
      await setDoc(doc(db, `organizations/orono/members/${email}`), {
        email,
        roleId,
        status,
      });
    }
    await setDoc(doc(db, 'global_pdfs/pdf-1'), { name: 'Lab Safety' });
    await upload(ctx, SEEDED_PDF);
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('global_pdfs documents', () => {
  it('district staff and admins read and list them', async () => {
    for (const ctx of [asTeacher, asAdmin, asAdminWithoutMemberDoc]) {
      const db = ctx().firestore();
      await assertSucceeds(getDoc(doc(db, 'global_pdfs/pdf-1')));
      await assertSucceeds(getDocs(collection(db, 'global_pdfs')));
    }
  });

  it.each(nonReaders)('%s cannot read or list them', async (_label, ctx) => {
    const db = ctx().firestore();
    await assertFails(getDoc(doc(db, 'global_pdfs/pdf-1')));
    await assertFails(getDocs(collection(db, 'global_pdfs')));
  });

  it('only admins write them', async () => {
    await assertFails(
      setDoc(doc(asTeacher().firestore(), 'global_pdfs/pdf-2'), { name: 'X' })
    );
    await assertFails(
      deleteDoc(doc(asTeacher().firestore(), 'global_pdfs/pdf-1'))
    );
    const adminDb = asAdmin().firestore();
    await assertSucceeds(
      setDoc(doc(adminDb, 'global_pdfs/pdf-2'), { name: 'Y' })
    );
    await assertSucceeds(deleteDoc(doc(adminDb, 'global_pdfs/pdf-2')));
  });
});

describe('global_pdfs files', () => {
  it('district staff and admins read them', async () => {
    for (const ctx of [asTeacher, asAdmin, asAdminWithoutMemberDoc]) {
      await assertSucceeds(getBytes(ref(ctx().storage(), SEEDED_PDF)));
    }
  });

  it.each(nonReaders)('%s cannot read them', async (_label, ctx) => {
    await assertFails(getBytes(ref(ctx().storage(), SEEDED_PDF)));
  });

  it('only admins upload them', async () => {
    await assertFails(upload(asTeacher(), 'global_pdfs/2-teacher.pdf'));
    await assertSucceeds(upload(asAdmin(), 'global_pdfs/3-admin.pdf'));
  });
});
