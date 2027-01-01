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
const LIVE_DRAFTS = 'building_guided_learning';
const TOURS = 'building_guided_learning_tours';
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
const d2Admin = () => as('d2-da', D2_ADMIN, D2);
const oronoAdmin = () => as('o-da', ORONO_ADMIN);
const author = () => as('author-uid', ORONO_AUTHOR);
const handMade = () => as('owner', HAND_MADE);
type Db = ReturnType<typeof as>;

const draft = (extra: Record<string, unknown> = {}) => ({
  title: 'Gradebook',
  surface: 'web',
  steps: [],
  ...extra,
});
const snapshot = (extra: Record<string, unknown> = {}) => ({
  surface: 'web',
  set: { steps: [] },
  publishedAt: 1,
  ...extra,
});
const at = (db: Db, id: string, coll = DRAFTS) => doc(db, `${coll}/${id}`);
const idsOf = async (q: Query) =>
  (await getDocs(q)).docs.map((d) => d.id).sort();

const synced = (orgId: string) => ({
  source: 'organizationMembersSync',
  orgId,
  roleId: 'domain_admin',
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const seeds: [string, Record<string, unknown>][] = [
      [`admins/${ORONO_ADMIN}`, synced('orono')],
      [`admins/${D2_ADMIN}`, synced(D2)],
      [`admins/${HAND_MADE}`, { email: HAND_MADE }],
      [`tour_authors/${ORONO_AUTHOR}`, { addedAt: 1 }],
      [
        `organizations/orono/members/${ORONO_AUTHOR}`,
        { email: ORONO_AUTHOR, roleId: 'teacher', status: 'active' },
      ],
      [`${DRAFTS}/old`, draft({ authorUid: 'author-uid' })],
      [`${DRAFTS}/orono`, draft({ orgId: 'orono', authorUid: 'author-uid' })],
      [`${DRAFTS}/d2`, draft({ orgId: D2, authorUid: 'author-uid' })],
      [`${LIVE_DRAFTS}/liveOrono`, { title: 'Live', orgId: 'orono' }],
      [`${LIVE_DRAFTS}/liveOld`, { title: 'Live' }],
      [`${TOURS}/old`, snapshot()],
      [`${TOURS}/d2`, snapshot({ orgId: D2 })],
    ];
    for (const [path, data] of seeds) await setDoc(doc(db, path), data);
  });
});

describe("another district's admin and Orono's web tour drafts (AB-904)", () => {
  it('SECURITY: cannot list them', async () => {
    const drafts = collection(d2Admin(), DRAFTS);
    await assertFails(getDocs(drafts));
    await assertFails(getDocs(query(drafts, where('orgId', '==', 'orono'))));
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      for (const id of ['old', 'orono', 'd2'])
        await deleteDoc(doc(ctx.firestore(), `${DRAFTS}/${id}`));
    });
    await assertFails(getDocs(drafts));
  });

  it.each(['old', 'orono'])(
    'SECURITY: cannot read, edit, take or delete the %s draft',
    async (id) => {
      const ref = at(d2Admin(), id);
      await assertFails(getDoc(ref));
      await assertFails(updateDoc(ref, { title: 'Mine' }));
      await assertFails(setDoc(ref, draft()));
      await assertFails(setDoc(ref, draft({ orgId: D2 })));
      await assertFails(deleteDoc(ref));
    }
  );

  it('SECURITY: cannot plant a draft in Orono', async () => {
    await assertFails(setDoc(at(d2Admin(), 'new'), draft()));
    await assertFails(setDoc(at(d2Admin(), 'new'), draft({ orgId: 'orono' })));
  });

  it("SECURITY: cannot replace Orono's published copy or publish into Orono", async () => {
    const db = d2Admin();
    for (const orgId of [undefined, 'orono', D2]) {
      const copy = snapshot(orgId ? { orgId } : {});
      await assertFails(setDoc(at(db, 'old', TOURS), copy));
    }
    await assertFails(
      setDoc(at(db, 'orono', TOURS), snapshot({ orgId: 'orono' }))
    );
  });

  it('SECURITY: with no district claim, reaches no draft', async () => {
    const db = as('d2-da', D2_ADMIN);
    await assertFails(getDocs(collection(db, DRAFTS)));
    await assertFails(getDoc(at(db, 'old')));
    await assertFails(deleteDoc(at(db, 'old')));
    await assertFails(getDoc(at(db, 'd2')));
  });

  it.each(['orono', 'liveOrono', 'liveOld'])(
    'SECURITY: cannot publish at the id of the unpublished Orono draft %s',
    async (id) => {
      const db = d2Admin();
      for (const surface of ['web', 'spartboard'])
        await assertFails(
          setDoc(at(db, id, TOURS), snapshot({ orgId: D2, surface }))
        );
    }
  );

  it('works on its own drafts', async () => {
    const db = d2Admin();
    expect(
      await idsOf(query(collection(db, DRAFTS), where('orgId', '==', D2)))
    ).toEqual(['d2']);
    await assertSucceeds(getDoc(at(db, 'missing')));
    await assertSucceeds(setDoc(at(db, 'new'), draft({ orgId: D2 })));
    await assertSucceeds(updateDoc(at(db, 'd2'), { title: 'Renamed' }));
    await assertFails(updateDoc(at(db, 'd2'), { orgId: 'orono' }));
    await assertSucceeds(
      setDoc(at(db, 'd2', TOURS), snapshot({ orgId: D2, publishedAt: 2 }))
    );
    await assertSucceeds(setDoc(at(db, 'new', TOURS), snapshot({ orgId: D2 })));
    await assertSucceeds(deleteDoc(at(db, 'd2')));
  });
});

describe('Orono keeps its web tour drafts as before (AB-904)', () => {
  it.each([
    ['a synced admin', oronoAdmin],
    ['a synced admin with the claim', () => as('o-da', ORONO_ADMIN, 'orono')],
    ['a tour author', author],
    ['a hand-made admin', handMade],
  ])('%s lists every draft, unstamped ones included', async (_who, db) => {
    expect(await idsOf(collection(db(), DRAFTS))).toEqual([
      'd2',
      'old',
      'orono',
    ]);
  });

  it.each([
    ['a synced admin', oronoAdmin],
    ['a tour author', author],
  ])(
    '%s reads, edits and deletes with or without the stamp',
    async (_who, make) => {
      const db = make();
      const mine = { authorUid: 'author-uid' };
      for (const id of ['old', 'orono']) {
        await assertSucceeds(getDoc(at(db, id)));
        await assertSucceeds(setDoc(at(db, id), draft(mine)));
        await assertSucceeds(
          setDoc(at(db, id), draft({ ...mine, orgId: 'orono' }))
        );
        await assertSucceeds(updateDoc(at(db, id), { webFixDismissed: {} }));
        await assertSucceeds(
          setDoc(at(db, id, TOURS), snapshot({ orgId: 'orono' }))
        );
        await assertSucceeds(deleteDoc(at(db, id)));
      }
      await assertSucceeds(getDoc(at(db, 'missing')));
      await assertSucceeds(setDoc(at(db, 'new'), draft(mine)));
      await assertSucceeds(
        setDoc(at(db, 'new2'), draft({ ...mine, orgId: 'orono' }))
      );
    }
  );

  it.each([
    ['a synced admin', oronoAdmin],
    ['a tour author', author],
  ])(
    "%s cannot open, change or move another district's",
    async (_who, make) => {
      const db = make();
      const mine = { authorUid: 'author-uid' };
      await assertFails(getDoc(at(db, 'd2')));
      await assertFails(updateDoc(at(db, 'd2'), { title: 'Mine' }));
      await assertFails(deleteDoc(at(db, 'd2')));
      await assertFails(setDoc(at(db, 'new'), draft({ ...mine, orgId: D2 })));
      await assertFails(updateDoc(at(db, 'old'), { orgId: D2 }));
      await assertFails(
        setDoc(at(db, 'd2', TOURS), snapshot({ orgId: D2, publishedAt: 2 }))
      );
    }
  );

  it("a hand-made admin edits any district's draft and never moves it", async () => {
    const db = handMade();
    await assertSucceeds(getDoc(at(db, 'd2')));
    await assertSucceeds(updateDoc(at(db, 'd2'), { title: 'Fixed' }));
    await assertFails(setDoc(at(db, 'd2'), draft()));
    await assertSucceeds(
      setDoc(at(db, 'd2', TOURS), snapshot({ orgId: D2, publishedAt: 2 }))
    );
    await assertSucceeds(deleteDoc(at(db, 'd2')));
  });
});
