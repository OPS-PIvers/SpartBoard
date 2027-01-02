import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const AUTHOR = 'author-uid';
const STAFF_EMAIL = 'colleague@orono.k12.mn.us';
const COLL = 'shared_library_items';

let testEnv: RulesTestEnvironment;

const share = (over: Record<string, unknown> = {}) => ({
  library: 'flashcards',
  title: 'Cells',
  content: { cards: [] },
  originalAuthor: AUTHOR,
  sharedAt: 1,
  ...over,
});

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `organizations/orono/members/${STAFF_EMAIL}`), {
      status: 'active',
      roleId: 'teacher',
    });
    await setDoc(doc(db, `${COLL}/existing`), share());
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
const author = () => as(AUTHOR, google('author@orono.k12.mn.us'));
const colleague = () => as('staff-uid', google(STAFF_EMAIL));

describe('shared_library_items create', () => {
  it.each(['videoActivity', 'flashcards'])(
    'lets a staff author share %s',
    async (library) => {
      await assertSucceeds(
        setDoc(doc(author(), `${COLL}/ok-${library}`), share({ library }))
      );
    }
  );

  it.each<[string, Record<string, unknown>]>([
    ['another library', { library: 'quiz' }],
    ['an extra field', { publicShareId: 'x' }],
    ['content that is not a map', { content: 'x' }],
    ['another author', { originalAuthor: 'someone-else' }],
    ['another district', { orgId: 'elsewhere' }],
  ])('refuses %s', async (_label, over) => {
    await assertFails(setDoc(doc(author(), `${COLL}/bad`), share(over)));
  });

  it('refuses students and anonymous sessions', async () => {
    const kid = as('kid', {
      ...google('kid@orono.k12.mn.us'),
      studentRole: true,
    });
    const anon = as('anon', { firebase: { sign_in_provider: 'anonymous' } });
    await assertFails(
      setDoc(doc(kid, `${COLL}/kid`), share({ originalAuthor: 'kid' }))
    );
    await assertFails(
      setDoc(doc(anon, `${COLL}/anon`), share({ originalAuthor: 'anon' }))
    );
  });
});

describe('shared_library_items list, edit and delete', () => {
  it('refuses listing and edits', async () => {
    await assertFails(getDocs(collection(colleague(), COLL)));
    await assertFails(
      updateDoc(doc(author(), `${COLL}/existing`), { title: 'x' })
    );
  });

  it('lets only the author delete', async () => {
    await assertFails(deleteDoc(doc(colleague(), `${COLL}/existing`)));
    await assertSucceeds(deleteDoc(doc(author(), `${COLL}/existing`)));
  });
});

describe('shared_library_items delete by an admin', () => {
  const HAND_MADE = 'site-admin@orono.k12.mn.us';
  const DOMAIN = 'domain-admin@orono.k12.mn.us';
  const LAKEVIEW = 'domain-admin@lakeview.k12.mn.us';
  const lakeviewAdmin = () =>
    as('uid-lakeview-admin', { ...google(LAKEVIEW), orgId: 'lakeview' });

  beforeAll(async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, `admins/${HAND_MADE}`), { email: HAND_MADE });
      for (const [email, orgId] of [
        [DOMAIN, 'orono'],
        [LAKEVIEW, 'lakeview'],
      ])
        await setDoc(doc(db, `admins/${email}`), {
          source: 'organizationMembersSync',
          orgId,
          roleId: 'domain_admin',
        });
      for (const id of ['by-site', 'by-domain', 'kept'])
        await setDoc(doc(db, `${COLL}/${id}`), share());
      await setDoc(doc(db, `${COLL}/lakeview`), share({ orgId: 'lakeview' }));
    });
  });

  it("lets an admin delete a teacher's link", async () => {
    await assertSucceeds(
      deleteDoc(doc(as('uid-site', google(HAND_MADE)), `${COLL}/by-site`))
    );
    await assertSucceeds(
      deleteDoc(doc(as('uid-domain', google(DOMAIN)), `${COLL}/by-domain`))
    );
  });

  it("keeps a synced admin inside their district and a teacher off another's link", async () => {
    await assertFails(deleteDoc(doc(lakeviewAdmin(), `${COLL}/kept`)));
    await assertFails(
      deleteDoc(doc(as('uid-domain', google(DOMAIN)), `${COLL}/lakeview`))
    );
    await assertFails(deleteDoc(doc(colleague(), `${COLL}/kept`)));
    await assertSucceeds(
      deleteDoc(doc(as('uid-site', google(HAND_MADE)), `${COLL}/lakeview`))
    );
  });
});
