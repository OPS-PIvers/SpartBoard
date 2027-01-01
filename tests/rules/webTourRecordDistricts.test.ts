import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  type Query,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const D2 = 'district2';
const DRAFTS = 'building_web_tours';
const TOURS = 'building_guided_learning_tours';
const LINKS = 'admin_settings/tour_public_links/tours';
const ARTICLES = 'freshservice_articles';
const ORONO_ADMIN = 'da@orono.k12.mn.us';
const ORONO_AUTHOR = 'author@orono.k12.mn.us';
const HAND_MADE = 'owner@example.com';
const D2_ADMIN = 'da@district2.example.org';

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});
afterAll(async () => {
  await testEnv?.cleanup();
});

const as = (uid: string, email: string, orgId?: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
      ...(orgId ? { orgId } : {}),
    })
    .firestore();
type Db = ReturnType<typeof as>;
const d2Admin = () => as('d2-da', D2_ADMIN, D2);
const oronoAdmin = () => as('o-da', ORONO_ADMIN);
const author = () => as('author-uid', ORONO_AUTHOR);
const handMade = () => as('owner', HAND_MADE);

const link = (confirmedBy: string, extra: Record<string, unknown> = {}) => ({
  token: '0123456789abcdef0123456789abcdef',
  fingerprint: 'f',
  kind: 'web',
  confirmedBy,
  confirmedAt: 1,
  pictures: {},
  ...extra,
});
const off = { reason: 'admin', at: 2 };
const idsOf = async (q: Query) =>
  (await getDocs(q)).docs.map((d) => d.id).sort();
const synced = (orgId: string) => ({
  source: 'organizationMembersSync',
  orgId,
  roleId: 'domain_admin',
});

const ORG: Record<string, { orgId?: string }> = {
  old: {},
  orono: { orgId: 'orono' },
  d2: { orgId: D2 },
};

beforeEach(async () => {
  await testEnv.clearFirestore();
  const docs: Record<string, Record<string, unknown>> = {
    [`admins/${ORONO_ADMIN}`]: synced('orono'),
    [`admins/${D2_ADMIN}`]: synced(D2),
    [`admins/${HAND_MADE}`]: { email: HAND_MADE },
    [`tour_authors/${ORONO_AUTHOR}`]: { addedAt: 1 },
    [`organizations/orono/members/${ORONO_AUTHOR}`]: {
      email: ORONO_AUTHOR,
      roleId: 'teacher',
      status: 'active',
    },
    'admin_settings/feature-x': { enabled: true },
    [`${TOURS}/gone/runs/u1`]: { v: 1 },
  };
  for (const [id, org] of Object.entries(ORG)) {
    for (const tour of [id, `${id}-new`]) {
      docs[`${DRAFTS}/${tour}`] = { title: 'T', surface: 'web', ...org };
      docs[`${TOURS}/${tour}`] = { surface: 'web', set: {}, ...org };
    }
    docs[`${TOURS}/${id}/runs/u1`] = { v: 1 };
    docs[`${TOURS}/${id}/stats/counts`] = { plays: 1 };
    docs[`${LINKS}/${id}`] = link(ORONO_ADMIN, org);
    docs[`${ARTICLES}/${id}`] = { articleId: 7, ...org };
  }
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await Promise.all(
      Object.entries(docs).map(([path, data]) => setDoc(doc(db, path), data))
    );
  });
});

const inOrg = (db: Db, coll: string, orgId: string) =>
  query(collection(db, coll), where('orgId', '==', orgId));

describe("another district's admin and Orono's tour records (AB-922)", () => {
  it.each([LINKS, ARTICLES])('SECURITY: cannot list %s', async (coll) => {
    const db = d2Admin();
    await assertFails(getDocs(collection(db, coll)));
    await assertFails(getDocs(inOrg(db, coll, 'orono')));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      for (const id of Object.keys(ORG))
        await deleteDoc(doc(ctx.firestore(), `${coll}/${id}`));
    });
    await assertFails(getDocs(collection(db, coll)));
  });

  it.each(['old', 'orono'])(
    'SECURITY: cannot read the link, runs, counts or article of %s',
    async (id) => {
      const db = d2Admin();
      await assertFails(getDoc(doc(db, `${LINKS}/${id}`)));
      await assertFails(getDoc(doc(db, `${ARTICLES}/${id}`)));
      await assertFails(getDocs(collection(db, `${TOURS}/${id}/runs`)));
      await assertFails(getDoc(doc(db, `${TOURS}/${id}/runs/u1`)));
      await assertFails(getDocs(collection(db, `${TOURS}/${id}/stats`)));
      await assertFails(getDoc(doc(db, `${TOURS}/${id}/stats/counts`)));
    }
  );

  it('SECURITY: cannot read the leftover runs of an unpublished tour', async () => {
    await assertFails(getDocs(collection(d2Admin(), `${TOURS}/gone/runs`)));
  });

  it.each(['old', 'orono'])(
    'SECURITY: cannot switch, replace, take or delete the link of %s',
    async (id) => {
      const ref = doc(d2Admin(), `${LINKS}/${id}`);
      await assertFails(updateDoc(ref, { off }));
      await assertFails(updateDoc(ref, { orgId: D2 }));
      await assertFails(setDoc(ref, link(D2_ADMIN)));
      await assertFails(setDoc(ref, link(D2_ADMIN, { orgId: D2 })));
      await assertFails(deleteDoc(ref));
    }
  );

  it.each(['old-new', 'orono-new', 'missing'])(
    'SECURITY: cannot make a link for %s',
    async (id) => {
      const ref = doc(d2Admin(), `${LINKS}/${id}`);
      for (const org of [{}, { orgId: 'orono' }, { orgId: D2 }])
        await assertFails(setDoc(ref, link(D2_ADMIN, org)));
    }
  );

  it('SECURITY: with no district claim, reaches no record', async () => {
    const db = as('d2-da', D2_ADMIN);
    for (const coll of [LINKS, ARTICLES]) {
      await assertFails(getDocs(collection(db, coll)));
      await assertFails(getDoc(doc(db, `${coll}/old`)));
      await assertFails(getDoc(doc(db, `${coll}/d2`)));
    }
    await assertFails(getDocs(collection(db, `${TOURS}/old/runs`)));
  });

  it('works on its own records', async () => {
    const db = d2Admin();
    expect(await idsOf(inOrg(db, LINKS, D2))).toEqual(['d2']);
    expect(await idsOf(inOrg(db, ARTICLES, D2))).toEqual(['d2']);
    await assertSucceeds(getDoc(doc(db, `${LINKS}/missing`)));
    await assertSucceeds(getDoc(doc(db, `${ARTICLES}/missing`)));
    await assertSucceeds(getDocs(collection(db, `${TOURS}/d2/runs`)));
    await assertSucceeds(getDocs(collection(db, `${TOURS}/d2/stats`)));
    const mine = link(D2_ADMIN, { orgId: D2 });
    await assertSucceeds(setDoc(doc(db, `${LINKS}/d2-new`), mine));
    await assertSucceeds(setDoc(doc(db, `${LINKS}/d2`), mine));
    await assertSucceeds(updateDoc(doc(db, `${LINKS}/d2`), { off }));
    await assertFails(updateDoc(doc(db, `${LINKS}/d2`), { orgId: 'orono' }));
    await assertSucceeds(deleteDoc(doc(db, `${LINKS}/d2`)));
    await assertSucceeds(getDoc(doc(db, 'admin_settings/feature-x')));
  });
});

describe('Orono keeps its tour records as before (AB-922)', () => {
  it.each([
    ['a synced admin', oronoAdmin],
    ['a synced admin with the claim', () => as('o-da', ORONO_ADMIN, 'orono')],
    ['a tour author', author],
    ['a hand-made admin', handMade],
  ])('%s lists every link and article unfiltered', async (_who, make) => {
    const db = make();
    for (const coll of [LINKS, ARTICLES])
      expect(await idsOf(collection(db, coll))).toEqual(['d2', 'old', 'orono']);
    for (const id of ['old', 'orono']) {
      await assertSucceeds(getDoc(doc(db, `${LINKS}/${id}`)));
      await assertSucceeds(getDoc(doc(db, `${ARTICLES}/${id}`)));
      await assertSucceeds(getDocs(collection(db, `${TOURS}/${id}/runs`)));
      await assertSucceeds(getDocs(collection(db, `${TOURS}/${id}/stats`)));
    }
  });

  it('an admin reads the leftover runs of an unpublished tour', async () => {
    await assertSucceeds(
      getDocs(collection(oronoAdmin(), `${TOURS}/gone/runs`))
    );
  });

  it('an admin deletes a link', async () => {
    await assertSucceeds(deleteDoc(doc(oronoAdmin(), `${LINKS}/old`)));
  });

  it.each([
    ['a synced admin', oronoAdmin, ORONO_ADMIN],
    ['a tour author', author, ORONO_AUTHOR],
  ])(
    '%s makes and switches links with or without the stamp',
    async (_who, make, email) => {
      const db = make();
      await assertSucceeds(setDoc(doc(db, `${LINKS}/old-new`), link(email)));
      await assertSucceeds(
        setDoc(doc(db, `${LINKS}/orono-new`), link(email, { orgId: 'orono' }))
      );
      for (const id of ['old', 'orono']) {
        const ref = doc(db, `${LINKS}/${id}`);
        await assertSucceeds(updateDoc(ref, { off }));
        await assertSucceeds(setDoc(ref, link(email)));
        await assertSucceeds(setDoc(ref, link(email, { orgId: 'orono' })));
      }
    }
  );

  it.each([
    ['a synced admin', oronoAdmin, ORONO_ADMIN],
    ['a tour author', author, ORONO_AUTHOR],
  ])(
    "%s cannot open, change or make another district's",
    async (_who, make, email) => {
      const db = make();
      await assertFails(getDoc(doc(db, `${LINKS}/d2`)));
      await assertFails(getDoc(doc(db, `${ARTICLES}/d2`)));
      await assertFails(getDocs(collection(db, `${TOURS}/d2/runs`)));
      await assertFails(getDoc(doc(db, `${TOURS}/d2/stats/counts`)));
      await assertFails(updateDoc(doc(db, `${LINKS}/d2`), { off }));
      await assertFails(updateDoc(doc(db, `${LINKS}/old`), { orgId: D2 }));
      for (const org of [{}, { orgId: 'orono' }, { orgId: D2 }])
        await assertFails(setDoc(doc(db, `${LINKS}/d2-new`), link(email, org)));
    }
  );

  it("a hand-made admin works on any district's link and never moves it", async () => {
    const db = handMade();
    const ref = doc(db, `${LINKS}/d2`);
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(updateDoc(ref, { off }));
    await assertFails(setDoc(ref, link(HAND_MADE)));
    await assertFails(setDoc(doc(db, `${LINKS}/d2-new`), link(HAND_MADE)));
    await assertSucceeds(
      setDoc(doc(db, `${LINKS}/d2-new`), link(HAND_MADE, { orgId: D2 }))
    );
    await assertSucceeds(getDocs(collection(db, `${TOURS}/d2/runs`)));
    await assertSucceeds(deleteDoc(ref));
  });
});
