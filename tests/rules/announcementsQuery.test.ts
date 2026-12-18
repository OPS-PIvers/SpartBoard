import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  setDoc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  doc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-rules-test-announcements';
const ORONO = 'orono';
const OTHER = 'other-org';

const MEMBER_UID = 'member-uid';
const MEMBER_EMAIL = 'teacher@orono.k12.mn.us';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: process.env.FIRESTORE_EMULATOR_HOST?.split(':')[0] ?? '127.0.0.1',
      port: Number(
        process.env.FIRESTORE_EMULATOR_HOST?.split(':')[1] ?? '8080'
      ),
    },
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `organizations/${ORONO}/members/${MEMBER_EMAIL}`), {
      email: MEMBER_EMAIL,
      orgId: ORONO,
      roleId: 'teacher',
      status: 'active',
    });
    await setDoc(doc(db, 'announcements/legacy'), {
      title: 'legacy',
      isActive: true,
    });
    await setDoc(doc(db, 'announcements/explicit-null-org'), {
      title: 'explicit null org',
      isActive: true,
      orgId: null,
    });
    await setDoc(doc(db, 'announcements/other-org-active'), {
      title: 'other org',
      isActive: true,
      orgId: OTHER,
    });
  });
});

const asMember = () =>
  testEnv
    .authenticatedContext(MEMBER_UID, {
      email: MEMBER_EMAIL,
      email_verified: true,
    })
    .firestore();

describe('announcements list-query tenant isolation', () => {
  it('sanity: a direct getDoc on the foreign-org doc is correctly denied by the rule', async () => {
    const db = asMember();
    await assertFails(getDoc(doc(db, 'announcements/other-org-active')));
  });

  it('an unscoped isActive list is denied (cannot return foreign-org docs)', async () => {
    const q = query(
      collection(asMember(), 'announcements'),
      where('isActive', '==', true)
    );
    await assertFails(getDocs(q));
  });

  it('FIX: where(orgId==null) — the query AnnouncementOverlay now uses — excludes the foreign-org doc', async () => {
    const db = asMember();
    const q = query(
      collection(db, 'announcements'),
      where('orgId', '==', null)
    );
    const snap = await assertSucceeds(getDocs(q));
    const ids = snap.docs.map((d) => d.id).sort();
    expect(ids).toEqual(['explicit-null-org']);
  });

  it('Path A: where(orgId==orono) run by an org member returns only that org and excludes the foreign doc', async () => {
    const db = asMember();
    const q = query(
      collection(db, 'announcements'),
      where('orgId', '==', ORONO)
    );
    const snap = await assertSucceeds(getDocs(q));
    const ids = snap.docs.map((d) => d.id).sort();
    expect(ids).toEqual([]);
    expect(ids).not.toContain('other-org-active');
  });

  it('an anonymous caller cannot list unfiltered, but can still list orgId==null', async () => {
    const db = testEnv
      .authenticatedContext('anon-uid', {
        firebase: { sign_in_provider: 'anonymous' },
      })
      .firestore();
    const col = collection(db, 'announcements');
    await assertFails(getDocs(col));
    await assertFails(getDocs(query(col, where('isActive', '==', true))));
    await assertFails(getDocs(query(col, where('orgId', '==', ORONO))));
    await assertSucceeds(getDocs(query(col, where('orgId', '==', null))));
  });
});
