import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const AUTHOR = 'author-uid';
const AUTHOR_EMAIL = 'author@orono.k12.mn.us';
const STAFF_EMAIL = 'colleague@orono.k12.mn.us';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `organizations/orono/members/${STAFF_EMAIL}`), {
      status: 'active',
      roleId: 'teacher',
    });
    await setDoc(doc(db, 'shared_folders/existing'), share());
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

const google = (email: string): TokenOptions => ({
  email,
  email_verified: true,
  firebase: { sign_in_provider: 'google.com' },
});
const as = (uid: string, token: TokenOptions) =>
  testEnv.authenticatedContext(uid, token).firestore();
const author = () => as(AUTHOR, google(AUTHOR_EMAIL));
const colleague = () => as('staff-uid', google(STAFF_EMAIL));

function share(over: Record<string, unknown> = {}) {
  return {
    library: 'quiz',
    title: 'Unit 3',
    folders: [{ id: 'f1', name: 'Unit 3', parentId: null }],
    items: [{ shareId: 's1', folderId: 'f1', title: 'Cells' }],
    originalAuthor: AUTHOR,
    sharedAt: 1,
    ...over,
  };
}

describe('shared_folders create', () => {
  it('lets a staff author create a folder link', async () => {
    await assertSucceeds(setDoc(doc(author(), 'shared_folders/a'), share()));
  });
  it.each(['miniApp', 'videoActivity', 'flashcards'])(
    'lets a staff author create a %s folder link',
    async (library) => {
      await assertSucceeds(
        setDoc(
          doc(author(), `shared_folders/ok-${library}`),
          share({ library })
        )
      );
    }
  );
  it('lets a folder link carry a question bank share', async () => {
    await assertSucceeds(
      setDoc(doc(author(), 'shared_quizzes/bank'), {
        title: 'Cells bank',
        bank: { questions: [] },
        sourceIds: ['b1'],
        originalAuthor: AUTHOR,
        sharedAt: 1,
      })
    );
    await assertSucceeds(getDoc(doc(colleague(), 'shared_quizzes/bank')));
    await assertSucceeds(
      setDoc(
        doc(author(), 'shared_folders/with-bank'),
        share({
          items: [
            { shareId: 's1', folderId: 'f1', title: 'Cells' },
            { bankShareId: 'bank', folderId: 'f1', title: 'Cells bank' },
          ],
        })
      )
    );
  });
  it('refuses a link written under another author', async () => {
    await assertFails(setDoc(doc(colleague(), 'shared_folders/c'), share()));
  });
  it('refuses an unknown library', async () => {
    await assertFails(
      setDoc(doc(author(), 'shared_folders/d'), share({ library: 'rubric' }))
    );
  });
  it('refuses extra fields', async () => {
    await assertFails(
      setDoc(doc(author(), 'shared_folders/e'), share({ answerKey: {} }))
    );
  });
  it('refuses more than 300 items', async () => {
    const items = Array.from({ length: 301 }, (_, i) => ({
      shareId: `s${i}`,
      folderId: 'f1',
      title: 'x',
    }));
    await assertFails(
      setDoc(doc(author(), 'shared_folders/f'), share({ items }))
    );
  });
  it('refuses an anonymous session', async () => {
    const anon = as('anon-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    });
    await assertFails(
      setDoc(
        doc(anon, 'shared_folders/g'),
        share({ originalAuthor: 'anon-uid' })
      )
    );
  });
  it('refuses a student token', async () => {
    const kid = as('kid-uid', {
      ...google('kid@orono.k12.mn.us'),
      studentRole: true,
    });
    await assertFails(
      setDoc(doc(kid, 'shared_folders/h'), share({ originalAuthor: 'kid-uid' }))
    );
  });
});

describe('shared_folders reads, edits and deletes', () => {
  it('lets a colleague read the link by id', async () => {
    await assertSucceeds(getDoc(doc(colleague(), 'shared_folders/existing')));
  });
  it('refuses listing links', async () => {
    await assertFails(getDocs(collection(colleague(), 'shared_folders')));
  });
  it('refuses edits, the author included', async () => {
    await assertFails(
      updateDoc(doc(author(), 'shared_folders/existing'), { title: 'x' })
    );
  });
  it('refuses a colleague deleting the link', async () => {
    await assertFails(deleteDoc(doc(colleague(), 'shared_folders/existing')));
  });
  it('lets the author delete the link', async () => {
    await assertSucceeds(deleteDoc(doc(author(), 'shared_folders/existing')));
  });
});
