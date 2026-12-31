import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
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
} from 'firebase/firestore';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const ADMIN_EMAIL = 'admin@example.com';
const LINKS = 'admin_settings/tour_public_links/tours';
const LINK = `${LINKS}/set-1`;

let testEnv: RulesTestEnvironment;

const asAdmin = (verified = true) =>
  testEnv
    .authenticatedContext('admin-uid', {
      email: ADMIN_EMAIL,
      email_verified: verified,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asTeacher = () =>
  testEnv
    .authenticatedContext('teacher-uid', {
      email: 'teacher@example.com',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asAnon = () =>
  testEnv
    .authenticatedContext('anon-uid', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const asSignedOut = () => testEnv.unauthenticatedContext().firestore();

const record = (fingerprint = 'v1\nw web_tour_pictures/set-1/a.png ') => ({
  token: '0123456789abcdef0123456789abcdef',
  fingerprint,
  kind: 'web',
  confirmedBy: ADMIN_EMAIL,
  confirmedAt: 1,
});

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
    await setDoc(doc(ctx.firestore(), 'building_guided_learning_tours/set-1'), {
      surface: 'web',
    });
  });
});

describe('public tour link record', () => {
  it('lets an admin switch a tour public, re-confirm it and switch it off', async () => {
    await assertSucceeds(setDoc(doc(asAdmin(), LINK), record()));
    await assertSucceeds(getDoc(doc(asAdmin(), LINK)));
    await assertSucceeds(setDoc(doc(asAdmin(), LINK), record('v1\nw other')));
    await assertSucceeds(deleteDoc(doc(asAdmin(), LINK)));
  });

  it('never lets a non-admin switch a tour public, even one they wrote', async () => {
    for (const db of [asTeacher(), asAnon(), asSignedOut(), asAdmin(false)]) {
      await assertFails(setDoc(doc(db, LINK), record()));
      await assertFails(
        setDoc(doc(db, 'admin_settings/tour_public_links'), { on: true })
      );
    }
  });

  it('never lets a non-admin re-confirm, move or clear a public link, or read its token', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), LINK), {
        ...record(),
        off: { reason: 'pictures', at: 2 },
      });
    });
    for (const db of [asTeacher(), asAnon(), asSignedOut()]) {
      await assertFails(
        updateDoc(doc(db, LINK), { off: null, fingerprint: 'v1\nw new' })
      );
      await assertFails(deleteDoc(doc(db, LINK)));
      await assertFails(getDoc(doc(db, LINK)));
      await assertFails(
        getDocs(
          query(collection(db, LINKS), where('token', '==', record().token))
        )
      );
    }
  });
});
