import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  collection,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const PLC_ID = 'plc-links-test';
const LINK_PATH = `plcs/${PLC_ID}/links/l1`;

const LEAD = 'lead-uid';
const EDITOR = 'editor-uid';
const VIEWER = 'viewer-uid';
const OUTSIDER = 'outsider-uid';

let testEnv: RulesTestEnvironment;

const as = (uid: string) =>
  testEnv
    .authenticatedContext(uid, { email: `${uid}@example.com` })
    .firestore();

const member = (uid: string, role: string) => ({
  uid,
  email: `${uid}@example.com`,
  role,
  joinedAt: 1,
  status: 'active',
});

const link = (createdBy: string, extra: Record<string, unknown> = {}) => ({
  id: 'l1',
  title: 'Turn and Talk',
  url: 'https://docs.google.com/document/d/abc',
  note: 'Before Tuesday PD',
  createdBy,
  createdByName: 'Lead',
  createdAt: 1,
  updatedAt: 1,
  ...extra,
});

const seedLink = async () => {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), LINK_PATH), link(LEAD));
  });
};

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `plcs/${PLC_ID}`), {
      name: 'Group',
      leadUid: LEAD,
      memberUids: [LEAD, EDITOR, VIEWER],
      members: {
        [LEAD]: member(LEAD, 'lead'),
        [EDITOR]: member(EDITOR, 'member'),
        [VIEWER]: member(VIEWER, 'viewer'),
      },
      createdAt: 1,
      updatedAt: 1,
    });
  });
});

describe('read', () => {
  it('lets every member read and list links, viewers included', async () => {
    await seedLink();
    for (const uid of [LEAD, EDITOR, VIEWER]) {
      await assertSucceeds(getDoc(doc(as(uid), LINK_PATH)));
      await assertSucceeds(
        getDocs(collection(as(uid), `plcs/${PLC_ID}/links`))
      );
    }
  });

  it('denies outsiders', async () => {
    await seedLink();
    await assertFails(getDoc(doc(as(OUTSIDER), LINK_PATH)));
    await assertFails(
      getDocs(collection(as(OUTSIDER), `plcs/${PLC_ID}/links`))
    );
  });
});

describe('client writes refused (plcTeamItemsV1 writes links)', () => {
  it('refuses create for the lead, an editor, viewers and outsiders', async () => {
    await assertFails(setDoc(doc(as(LEAD), LINK_PATH), link(LEAD)));
    await assertFails(setDoc(doc(as(EDITOR), LINK_PATH), link(EDITOR)));
    await assertFails(setDoc(doc(as(VIEWER), LINK_PATH), link(VIEWER)));
    await assertFails(setDoc(doc(as(OUTSIDER), LINK_PATH), link(OUTSIDER)));
  });

  it('refuses update for everyone', async () => {
    await seedLink();
    for (const uid of [LEAD, EDITOR, VIEWER, OUTSIDER]) {
      await assertFails(
        updateDoc(doc(as(uid), LINK_PATH), { title: 'Renamed' })
      );
    }
  });

  it('refuses delete for everyone', async () => {
    await seedLink();
    for (const uid of [LEAD, EDITOR, VIEWER, OUTSIDER]) {
      await assertFails(deleteDoc(doc(as(uid), LINK_PATH)));
    }
  });
});
