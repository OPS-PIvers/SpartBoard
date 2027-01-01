import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

type District = 'orono' | 'lakeview';
const DISTRICTS: readonly District[] = ['orono', 'lakeview'];
const DOMAIN: Record<District, string> = {
  orono: 'orono.k12.mn.us',
  lakeview: 'lakeview.k12.mn.us',
};
const other = (d: District): District => (d === 'orono' ? 'lakeview' : 'orono');
const stampOf = (d: District) => (d === 'orono' ? {} : { orgId: d });
const uidOf = (d: District, role: string) => `dp-${d}-${role}`;

let testEnv: RulesTestEnvironment;

const as = (d: District, role: string, extra: Record<string, unknown> = {}) =>
  testEnv
    .authenticatedContext(uidOf(d, role), {
      email: `${role}@${DOMAIN[d]}`,
      email_verified: true,
      orgId: d,
      firebase: { sign_in_provider: 'google.com' },
      ...extra,
    })
    .firestore() as unknown as Firestore;

const bank = (
  id: string,
  ownerUid: string,
  extra: Record<string, unknown> = {}
) => ({
  id,
  ownerUid,
  plcIds: [],
  version: 1,
  title: 'Bank',
  questions: [],
  questionCount: 0,
  targetIds: [],
  targetCounts: {},
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});
const quiz = (id: string, uid: string, extra: Record<string, unknown>) => ({
  id,
  version: 1,
  title: 'Quiz',
  questions: [],
  participants: { [uid]: { joinedAt: 1 } },
  createdAt: 1,
  updatedAt: 1,
  updatedBy: uid,
  ...extra,
});
const draft = (d: District, id: string, kind: 'quiz' | 'bank') => ({
  id,
  kind,
  title: 'Item',
  questionCount: 0,
  status: 'draft',
  everyone: false,
  targetBuildings: [],
  targetGrades: [],
  targetEmails: [],
  gradeBuildings: [],
  syncGroupId: `${id}-group`,
  contentVersion: 0,
  createdAt: 1,
  updatedAt: 1,
  updatedBy: uidOf(d, 'admin'),
  ...stampOf(d),
});

const createBank = (db: Firestore, data: ReturnType<typeof bank>) => {
  const batch = writeBatch(db);
  batch.set(doc(db, `synced_bank_owners/${data.id}`), {
    ownerUid: data.ownerUid,
    at: 1,
  });
  batch.set(doc(db, `synced_question_banks/${data.id}`), data);
  return batch.commit();
};

const seed = (docs: Record<string, Record<string, unknown>>) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    await Promise.all(
      Object.entries(docs).map(([path, data]) => setDoc(doc(db, path), data))
    );
  });

const members = (d: District) =>
  Object.fromEntries(
    [
      ['admin', 'domain_admin'],
      ['building', 'building_admin'],
      ['teacher', 'teacher'],
      ['colleague', 'teacher'],
      ['former', 'domain_admin'],
    ].map(([role, roleId]) => [
      `organizations/${d}/members/${role}@${DOMAIN[d]}`,
      {
        email: `${role}@${DOMAIN[d]}`,
        orgId: d,
        roleId,
        status: role === 'former' ? 'inactive' : 'active',
      },
    ])
  );

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seed({
    ...members('orono'),
    ...members('lakeview'),
    [`admins/admin@${DOMAIN.orono}`]: {
      source: 'organizationMembersSync',
      orgId: 'orono',
      roleId: 'domain_admin',
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('a domain admin publishes a quiz and a bank for their own district', () => {
  it.each(DISTRICTS)('%s', async (d) => {
    const db = as(d, 'admin');
    const uid = uidOf(d, 'admin');
    const prefix = d === 'orono' ? '' : `${d}__`;
    const index = `district_library_index/published${d === 'orono' ? '' : `__${d}`}`;
    for (const kind of ['bank', 'quiz'] as const) {
      const id = `${prefix}${kind}-1`;
      const groupId = `${id}-group`;
      const item = doc(db, `district_library/${id}`);
      const path =
        kind === 'bank'
          ? `synced_question_banks/${groupId}`
          : `synced_quizzes/${groupId}`;
      const mark = { districtItemId: id, ...stampOf(d) };
      await assertSucceeds(getDoc(item));
      await assertSucceeds(setDoc(item, draft(d, id, kind)));
      await assertSucceeds(getDoc(doc(db, path)));
      await assertSucceeds(
        kind === 'bank'
          ? createBank(db, bank(groupId, uid, mark))
          : setDoc(doc(db, path), quiz(groupId, uid, mark))
      );
      const publish = writeBatch(db);
      publish.update(item, {
        contentVersion: 1,
        status: 'published',
        everyone: true,
        updatedBy: uid,
      });
      publish.set(
        doc(db, index),
        { items: { [id]: { everyone: true } }, updatedAt: 1 },
        { merge: true }
      );
      await assertSucceeds(publish.commit());
      await assertSucceeds(
        updateDoc(doc(db, path), {
          title: 'Corrected',
          version: 2,
          ...(kind === 'quiz' ? { updatedBy: uid } : {}),
        })
      );

      await assertSucceeds(getDoc(doc(as(d, 'teacher'), path)));
      await assertSucceeds(
        getDoc(doc(as(d, 'teacher'), `district_library/${id}`))
      );
      for (const role of ['teacher', 'building', 'admin']) {
        const outsider = as(other(d), role);
        await assertFails(getDoc(doc(outsider, path)));
        await assertFails(getDoc(doc(outsider, `district_library/${id}`)));
      }
      const correction = { title: 'X', version: 3 };
      for (const [who, role] of [
        [other(d), 'admin'],
        [d, 'teacher'],
        [d, 'building'],
      ] as const)
        await assertFails(
          updateDoc(doc(as(who, role), path), {
            ...correction,
            ...(kind === 'quiz' ? { updatedBy: uidOf(who, role) } : {}),
          })
        );
      await assertFails(
        updateDoc(doc(db, path), {
          ...correction,
          orgId: other(d),
          ...(kind === 'quiz' ? { updatedBy: uid } : {}),
        })
      );
    }
  });

  it('refuses library content for another district or from anyone else', async () => {
    const attempt = async (db: Firestore, uid: string, orgId?: string) => {
      const mark = { districtItemId: 'x', ...(orgId ? { orgId } : {}) };
      await assertFails(createBank(db, bank('x-bank', uid, mark)));
      await assertFails(
        setDoc(doc(db, 'synced_quizzes/x-quiz'), quiz('x-quiz', uid, mark))
      );
    };
    const lakeview = uidOf('lakeview', 'admin');
    await attempt(as('lakeview', 'admin'), lakeview);
    await attempt(as('lakeview', 'admin'), lakeview, 'orono');
    await attempt(as('orono', 'admin'), uidOf('orono', 'admin'), 'lakeview');
    await attempt(
      as('lakeview', 'admin', { unlicensed: true }),
      lakeview,
      'lakeview'
    );
    for (const role of ['teacher', 'building', 'former'])
      await attempt(as('lakeview', role), uidOf('lakeview', role), 'lakeview');
  });

  it('makes another district put its name in the item id', async () => {
    const db = as('lakeview', 'admin');
    for (const id of ['bank-1', 'orono__bank-1', 'lakeview-bank-1'])
      await assertFails(
        setDoc(doc(db, `district_library/${id}`), draft('lakeview', id, 'bank'))
      );
  });
});

describe('a bank a teacher shares stays in its district', () => {
  it.each(DISTRICTS)('%s', async (d) => {
    const uid = uidOf(d, 'teacher');
    const path = 'synced_question_banks/b1';
    await assertSucceeds(
      createBank(as(d, 'teacher'), bank('b1', uid, stampOf(d)))
    );
    await assertSucceeds(
      setDoc(
        doc(as(d, 'teacher'), path),
        bank('b1', uid, { ...stampOf(d), version: 2 })
      )
    );
    await assertSucceeds(getDoc(doc(as(d, 'colleague'), path)));
    for (const role of ['colleague', 'admin'])
      await assertFails(getDoc(doc(as(other(d), role), path)));
    await assertFails(
      updateDoc(doc(as(d, 'teacher'), path), { version: 3, orgId: other(d) })
    );
  });

  it('opens to a super admin of any district, never a synced Orono domain admin', async () => {
    await seed({
      [`admins/super@${DOMAIN.orono}`]: {
        source: 'organizationMembersSync',
        orgId: 'orono',
        roleId: 'super_admin',
      },
      [`admins/handmade@${DOMAIN.orono}`]: { addedAt: 1 },
      'synced_question_banks/b1': bank('b1', uidOf('lakeview', 'teacher'), {
        orgId: 'lakeview',
      }),
    });
    const path = 'synced_question_banks/b1';
    for (const role of ['super', 'handmade'])
      await assertSucceeds(getDoc(doc(as('orono', role), path)));
    await assertFails(getDoc(doc(as('orono', 'admin'), path)));
  });

  it('opens to a member of a group it is shared with in any district', async () => {
    await seed({
      'plcs/p1': { memberUids: [uidOf('lakeview', 'teacher')] },
      'synced_question_banks/b1': bank('b1', uidOf('orono', 'teacher'), {
        plcIds: ['p1'],
      }),
    });
    const path = 'synced_question_banks/b1';
    await assertSucceeds(getDoc(doc(as('lakeview', 'teacher'), path)));
    await assertFails(getDoc(doc(as('lakeview', 'colleague'), path)));
  });

  it('ZERO CHANGE: an Orono token with no district reads, creates and edits unstamped banks', async () => {
    const uid = uidOf('orono', 'teacher');
    const noClaim = (role: string) =>
      testEnv
        .authenticatedContext(uidOf('orono', role), {
          email: `${role}@${DOMAIN.orono}`,
          email_verified: true,
        })
        .firestore() as unknown as Firestore;
    const db = noClaim('teacher');
    await assertSucceeds(createBank(db, bank('b2', uid)));
    await assertSucceeds(
      setDoc(
        doc(db, 'synced_question_banks/b2'),
        bank('b2', uid, { version: 2 })
      )
    );
    for (const role of ['colleague', 'building', 'admin'])
      await assertSucceeds(
        getDoc(doc(noClaim(role), 'synced_question_banks/b2'))
      );
  });
});
