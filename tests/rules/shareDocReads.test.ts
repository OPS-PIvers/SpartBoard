// Share docs carry answer keys: only district staff, the author or an admin read them by id.
// Requires the Firestore emulator: pnpm run test:rules
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { addDoc, collection, doc, getDoc, setDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-share-doc-reads';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);
const AUTHOR = 'author-uid';
const STAFF_EMAIL = 'colleague@orono.k12.mn.us';
const ADMIN_EMAIL = 'boss@orono.k12.mn.us';
const STUDENT_MEMBER_EMAIL = 'kid@orono.k12.mn.us';
const INACTIVE_EMAIL = 'gone@orono.k12.mn.us';

const COLLECTIONS = [
  'shared_quizzes',
  'shared_assignments',
  'shared_video_activity_assignments',
  'shared_mini_apps',
  'shared_folders',
] as const;

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const coll of COLLECTIONS) {
      await setDoc(doc(db, `${coll}/s1`), {
        title: 'Cells',
        answerKey: { q1: 'a' },
        originalAuthor: AUTHOR,
        sharedAt: 1,
      });
    }
    await setDoc(doc(db, `organizations/orono/members/${STAFF_EMAIL}`), {
      status: 'active',
      roleId: 'teacher',
    });
    await setDoc(
      doc(db, `organizations/orono/members/${STUDENT_MEMBER_EMAIL}`),
      { status: 'active', roleId: 'student' }
    );
    await setDoc(doc(db, `organizations/orono/members/${INACTIVE_EMAIL}`), {
      status: 'inactive',
      roleId: 'teacher',
    });
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), {});
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

const as = (uid: string, token: TokenOptions) =>
  testEnv.authenticatedContext(uid, token).firestore();
const google = (email: string): TokenOptions => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
});

const allowed: [string, () => ReturnType<typeof as>][] = [
  [
    'district staff with a member doc',
    () => as('staff-uid', google(STAFF_EMAIL)),
  ],
  ['the author', () => as(AUTHOR, google('author@school.edu'))],
  ['an admin', () => as('admin-uid', google(ADMIN_EMAIL))],
];

const refused: [string, () => ReturnType<typeof as>][] = [
  [
    'an anonymous session',
    () => as('anon-uid', { firebase: { sign_in_provider: 'anonymous' } }),
  ],
  [
    'a PIN token',
    () =>
      as('pin-uid', {
        email: '',
        studentRole: true,
        pinLogin: true,
        firebase: { sign_in_provider: 'custom' },
      }),
  ],
  [
    'a studentRole token',
    () =>
      as('sso-uid', {
        ...google('sso@orono.k12.mn.us'),
        studentRole: true,
      }),
  ],
  [
    'a district account with no member doc',
    () => as('nodoc-uid', google('nodoc@orono.k12.mn.us')),
  ],
  [
    'a district account whose member doc is a student',
    () => as('kid-uid', google(STUDENT_MEMBER_EMAIL)),
  ],
  [
    'a district account whose member doc is inactive',
    () => as('gone-uid', google(INACTIVE_EMAIL)),
  ],
  [
    'an unverified district address',
    () =>
      as('unverified-uid', {
        email: STAFF_EMAIL,
        email_verified: false,
        firebase: { sign_in_provider: 'password' },
      }),
  ],
  [
    'an account outside the district',
    () => as('ext-uid', google('someone@gmail.com')),
  ],
];

describe.each(COLLECTIONS)('%s get', (coll) => {
  it.each(allowed)('lets %s read a share by id', async (_label, db) => {
    await assertSucceeds(getDoc(doc(db(), `${coll}/s1`)));
  });

  it.each(refused)('refuses %s', async (_label, db) => {
    await assertFails(getDoc(doc(db(), `${coll}/s1`)));
  });

  it('refuses signed-out reads', async () => {
    await assertFails(
      getDoc(doc(testEnv.unauthenticatedContext().firestore(), `${coll}/s1`))
    );
  });

  it('tells staff a missing share is missing rather than refusing', async () => {
    await assertSucceeds(
      getDoc(doc(as('staff-uid', google(STAFF_EMAIL)), `${coll}/missing`))
    );
  });
});

describe('share creates are unchanged', () => {
  it('lets a staff author create a quiz share', async () => {
    await assertSucceeds(
      addDoc(
        collection(
          as(AUTHOR, google('author@orono.k12.mn.us')),
          'shared_quizzes'
        ),
        { title: 'Q', originalAuthor: AUTHOR, sharedAt: 1 }
      )
    );
  });
  it('refuses an anonymous quiz share', async () => {
    await assertFails(
      addDoc(
        collection(
          as('anon-uid', { firebase: { sign_in_provider: 'anonymous' } }),
          'shared_quizzes'
        ),
        { title: 'Q', originalAuthor: 'anon-uid', sharedAt: 1 }
      )
    );
  });
});
