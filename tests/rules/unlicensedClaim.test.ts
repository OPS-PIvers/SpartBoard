// The `unlicensed` claim (functions/src/signInLicense.ts) keeps a district with no license out of its own user docs.
//
// Requires a running Firestore emulator. Invoke via:
//   pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
  type TokenOptions,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore';

const PROJECT_ID = 'spartboard-unlicensed-claim';
const ORONO_UID = 'orono-teacher-uid';
const ORONO_EMAIL = 'teacher@orono.k12.mn.us';
const OTHER_UID = 'district2-teacher-uid';
const OTHER_EMAIL = 'teacher@district2.example.org';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const google = (email: string, extra: TokenOptions = {}): TokenOptions => ({
  email,
  email_verified: true,
  studentRole: false,
  classIds: [],
  firebase: { sign_in_provider: 'google.com' },
  ...extra,
});

const asUser = (uid: string, token: TokenOptions) =>
  testEnv.authenticatedContext(uid, token).firestore();

const seed = async (path: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });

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
  for (const uid of [ORONO_UID, OTHER_UID]) {
    await seed(`users/${uid}`, { uid });
    await seed(`users/${uid}/dashboards/d1`, { id: 'd1', name: 'Board' });
    await seed(`users/${uid}/quizzes/q1`, { id: 'q1', title: 'Quiz' });
  }
  await seed('organizations/district2', {
    id: 'district2',
    name: 'District Two',
    status: 'archived',
  });
});

type Db = ReturnType<typeof asUser>;
const reads = (db: Db, uid: string): Array<() => Promise<unknown>> => [
  () => getDoc(doc(db, `users/${uid}/dashboards/d1`)),
  () => getDoc(doc(db, `users/${uid}/quizzes/q1`)),
];
const writes = (db: Db, uid: string): Array<() => Promise<unknown>> => [
  () => setDoc(doc(db, `users/${uid}/dashboards/d1`), { id: 'd1', name: 'X' }),
  () => setDoc(doc(db, `users/${uid}/dashboards/d2`), { id: 'd2', name: 'Y' }),
  () => setDoc(doc(db, `users/${uid}/quizzes/q1`), { id: 'q1', title: 'Z' }),
  () => deleteDoc(doc(db, `users/${uid}/dashboards/d1`)),
];

describe('an unlicensed district', () => {
  it('cannot read its own user docs', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL, { unlicensed: true }));
    for (const p of reads(db, OTHER_UID)) await assertFails(p());
  });

  it('cannot write its own user docs', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL, { unlicensed: true }));
    for (const p of writes(db, OTHER_UID)) await assertFails(p());
  });

  it('cannot read or write another user docs', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL, { unlicensed: true }));
    for (const p of reads(db, ORONO_UID)) await assertFails(p());
    for (const p of writes(db, ORONO_UID)) await assertFails(p());
  });

  it('keeps its root profile doc, as a deactivated account does', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL, { unlicensed: true }));
    await assertSucceeds(getDoc(doc(db, `users/${OTHER_UID}`)));
  });
});

describe('without the claim nothing changes', () => {
  it('a licensed second-district teacher reads and writes their own docs', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL));
    for (const p of reads(db, OTHER_UID)) await assertSucceeds(p());
    for (const p of writes(db, OTHER_UID)) await assertSucceeds(p());
  });

  it('a licensed second-district teacher still cannot touch an Orono teacher docs', async () => {
    const db = asUser(OTHER_UID, google(OTHER_EMAIL));
    for (const p of reads(db, ORONO_UID)) await assertFails(p());
    for (const p of writes(db, ORONO_UID)) await assertFails(p());
  });

  it('an Orono teacher reads and writes their own docs', async () => {
    const db = asUser(ORONO_UID, google(ORONO_EMAIL));
    for (const p of reads(db, ORONO_UID)) await assertSucceeds(p());
    for (const p of writes(db, ORONO_UID)) await assertSucceeds(p());
  });

  it('an explicit false claim is not a lockout', async () => {
    const db = asUser(ORONO_UID, google(ORONO_EMAIL, { unlicensed: false }));
    for (const p of reads(db, ORONO_UID)) await assertSucceeds(p());
    for (const p of writes(db, ORONO_UID)) await assertSucceeds(p());
  });
});
