// shared_mini_apps: staff (member doc) read by id, author-stamped create with a key allowlist, no list.
// Requires the Firestore emulator: pnpm run test:rules
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-shared-mini-apps';
const AUTHOR_UID = 'author-uid';
const COLLEAGUE_UID = 'colleague-uid';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(RULES_PATH, 'utf8') },
  });
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'shared_mini_apps/s1'), {
      title: 'Cells',
      html: '<p>hi</p>',
      collectsResults: true,
      answerKey: { questions: { q1: { correct: 'a' } } },
      originalAuthor: AUTHOR_UID,
      sharedAt: 1,
    });
    for (const uid of [AUTHOR_UID, COLLEAGUE_UID]) {
      await setDoc(
        doc(
          ctx.firestore(),
          `organizations/orono/members/${uid}@orono.k12.mn.us`
        ),
        { status: 'active', roleId: 'teacher' }
      );
    }
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

const staff = (uid: string) =>
  testEnv
    .authenticatedContext(uid, {
      email: `${uid}@orono.k12.mn.us`,
      email_verified: true,
    })
    .firestore();
const student = () =>
  testEnv
    .authenticatedContext('student-uid', {
      email: 'student@orono.k12.mn.us',
      email_verified: true,
      studentRole: true,
    })
    .firestore();
const anon = () =>
  testEnv
    .authenticatedContext('anon-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const valid = (author: string) => ({
  title: 'Cells',
  html: '<p>hi</p>',
  collectsResults: true,
  manifest: { questions: [{ id: 'q1', type: 'mc', prompt: 'P' }] },
  answerKey: { questions: { q1: { correct: 'a' } } },
  originalAuthor: author,
  sharedAt: Date.now(),
});

describe('shared_mini_apps read', () => {
  it('lets a colleague read a share by id', async () => {
    await assertSucceeds(
      getDoc(doc(staff(COLLEAGUE_UID), 'shared_mini_apps/s1'))
    );
  });
  it('refuses a district account with no staff member doc', async () => {
    await assertFails(getDoc(doc(staff('nodoc-uid'), 'shared_mini_apps/s1')));
  });
  it('refuses students and anonymous users, since it carries the key', async () => {
    await assertFails(getDoc(doc(student(), 'shared_mini_apps/s1')));
    await assertFails(getDoc(doc(anon(), 'shared_mini_apps/s1')));
  });
  it('refuses listing the collection', async () => {
    await assertFails(
      getDocs(collection(staff(COLLEAGUE_UID), 'shared_mini_apps'))
    );
  });
  it('refuses signed-out reads', async () => {
    await assertFails(
      getDoc(
        doc(testEnv.unauthenticatedContext().firestore(), 'shared_mini_apps/s1')
      )
    );
  });
});

describe('shared_mini_apps create', () => {
  it('lets staff share their own app', async () => {
    await assertSucceeds(
      addDoc(
        collection(staff(AUTHOR_UID), 'shared_mini_apps'),
        valid(AUTHOR_UID)
      )
    );
  });
  it('refuses a share stamped with someone else as author', async () => {
    await assertFails(
      addDoc(
        collection(staff(AUTHOR_UID), 'shared_mini_apps'),
        valid(COLLEAGUE_UID)
      )
    );
  });
  it('lets staff share a big app by its Drive file, and a colleague read it', async () => {
    const ref = await assertSucceeds(
      addDoc(collection(staff(AUTHOR_UID), 'shared_mini_apps'), {
        ...valid(AUTHOR_UID),
        html: '',
        htmlFile: { driveFileId: 'drive-file-1', bytes: 21_000_000 },
        submitCheck: { len: 21_000_000, submits: true },
      })
    );
    await assertSucceeds(getDoc(doc(staff(COLLEAGUE_UID), ref.path)));
    await assertFails(getDoc(doc(student(), ref.path)));
  });
  it('refuses extra fields', async () => {
    await assertFails(
      addDoc(collection(staff(AUTHOR_UID), 'shared_mini_apps'), {
        ...valid(AUTHOR_UID),
        folderId: 'x',
      })
    );
  });
  it('refuses a share without HTML', async () => {
    const { html: _html, ...rest } = valid(AUTHOR_UID);
    await assertFails(
      addDoc(collection(staff(AUTHOR_UID), 'shared_mini_apps'), rest)
    );
  });
  it('refuses students', async () => {
    await assertFails(
      addDoc(collection(student(), 'shared_mini_apps'), valid('student-uid'))
    );
  });
});

describe('shared_mini_apps update and delete', () => {
  it('refuses updates, even for the author', async () => {
    await assertFails(
      updateDoc(doc(staff(AUTHOR_UID), 'shared_mini_apps/s1'), { title: 'X' })
    );
  });
  it('refuses a colleague deleting the share', async () => {
    await assertFails(
      deleteDoc(doc(staff(COLLEAGUE_UID), 'shared_mini_apps/s1'))
    );
  });
  it('lets the author revoke the share', async () => {
    await assertSucceeds(
      deleteDoc(doc(staff(AUTHOR_UID), 'shared_mini_apps/s1'))
    );
  });
});
