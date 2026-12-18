// Firestore security-rules regression for quota and server-written collections that clients only read.
// Requires the Firestore emulator: `pnpm run test:rules`.

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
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

const PROJECT_ID = 'spartboard-server-written';
const ADMIN_EMAIL = 'boss@example.com';
const ADMIN_UID = 'admin-1';
const TEACHER_UID = 't1';
const TEACHER_EMAIL = 'teacher@example.com';
const STUDENT_UID = 'student-1';
const OTHER_STUDENT_UID = 'student-2';
const ANON_UID = 'anon-1';
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const asAdmin = () =>
  testEnv
    .authenticatedContext(ADMIN_UID, {
      email: ADMIN_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asTeacher = (uid = TEACHER_UID, email = TEACHER_EMAIL) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

const asStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asPinStudent = (uid = STUDENT_UID) =>
  testEnv
    .authenticatedContext(uid, {
      studentRole: true,
      pinLogin: true,
      pinSessionId: 'session-1',
      classIds: ['class-1'],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();

const asAnonymous = () =>
  testEnv
    .authenticatedContext(ANON_UID, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

const asNobody = () => testEnv.unauthenticatedContext().firestore();

const seed = (docs: Record<string, Record<string, unknown>>) =>
  testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [path, data] of Object.entries(docs)) {
      await setDoc(doc(db, path), data);
    }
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
  await seed({ [`admins/${ADMIN_EMAIL}`]: {} });
});

describe('ai_usage', () => {
  const OWN = `ai_usage/${TEACHER_UID}_2026-12-11`;
  const OTHER = 'ai_usage/t2_2026-12-11';
  const LOOK_ALIKE = `ai_usage/${TEACHER_UID}0_2026-12-11`;

  beforeEach(() =>
    seed({
      [OWN]: { count: 3 },
      [OTHER]: { count: 5 },
      [LOOK_ALIKE]: { count: 7 },
    })
  );

  it('lets a user read their own {uid}_ quota doc', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), OWN)));
  });

  it("refuses another user's quota doc", async () => {
    await assertFails(getDoc(doc(asTeacher(), OTHER)));
  });

  it('refuses a doc whose id only starts with the uid', async () => {
    await assertFails(getDoc(doc(asTeacher(), LOOK_ALIKE)));
  });

  it('refuses a signed-out caller', async () => {
    await assertFails(getDoc(doc(asNobody(), OWN)));
  });

  it('lets an admin read any quota doc', async () => {
    await assertSucceeds(getDoc(doc(asAdmin(), OTHER)));
  });

  it('refuses every client write, own doc or admin', async () => {
    await assertFails(updateDoc(doc(asTeacher(), OWN), { count: 0 }));
    await assertFails(deleteDoc(doc(asTeacher(), OWN)));
    await assertFails(
      setDoc(doc(asTeacher(), `ai_usage/${TEACHER_UID}_2026-12-12`), {
        count: 0,
      })
    );
    await assertFails(updateDoc(doc(asAdmin(), OTHER), { count: 0 }));
    await assertFails(deleteDoc(doc(asAdmin(), OTHER)));
  });
});

describe('ai_call_log list and delete', () => {
  const LOG = 'ai_call_log/2026-10-10__quiz__gemini-3_5-flash-lite';

  beforeEach(() => seed({ [LOG]: { calls: 3 } }));

  it('lets an admin list the log and keeps teachers from listing', async () => {
    await assertSucceeds(getDocs(collection(asAdmin(), 'ai_call_log')));
    await assertFails(getDocs(collection(asTeacher(), 'ai_call_log')));
  });

  it('refuses a client delete, even from an admin', async () => {
    await assertFails(deleteDoc(doc(asAdmin(), LOG)));
  });
});

describe('tour_prompt_days delete', () => {
  const COUNT = 'tour_prompt_days/2026-12-08__first-use__timer__set_1';

  beforeEach(() => seed({ [COUNT]: { shown: 3 } }));

  it('refuses a client delete, even from an admin', async () => {
    await assertFails(deleteDoc(doc(asAdmin(), COUNT)));
    await assertFails(deleteDoc(doc(asTeacher(), COUNT)));
  });
});

describe('rollout_requests', () => {
  const REQUEST = 'rollout_requests/req-1';
  const request = (overrides: Record<string, unknown> = {}) => ({
    kind: 'pilot',
    name: 'Pat Teacher',
    email: TEACHER_EMAIL,
    role: 'Teacher',
    organization: 'Lakeview Schools',
    domain: 'example.com',
    size: '200',
    message: 'We would like to try it.',
    status: 'new',
    createdAt: Date.now(),
    submittedByUid: TEACHER_UID,
    ...overrides,
  });

  it('lets a signed-in user submit a request in their own name', async () => {
    await assertSucceeds(setDoc(doc(asTeacher(), REQUEST), request()));
  });

  it('refuses a request in another email or uid', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ email: 'else@example.com' }))
    );
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ submittedByUid: 't2' }))
    );
  });

  it('refuses a request with a bad shape', async () => {
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ status: 'approved' }))
    );
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ kind: 'other' }))
    );
    await assertFails(setDoc(doc(asTeacher(), REQUEST), request({ name: '' })));
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ extra: true }))
    );
    await assertFails(
      setDoc(doc(asTeacher(), REQUEST), request({ message: 'x'.repeat(5001) }))
    );
  });

  it('refuses an anonymous or signed-out caller', async () => {
    await assertFails(
      setDoc(doc(asAnonymous(), REQUEST), request({ submittedByUid: ANON_UID }))
    );
    await assertFails(setDoc(doc(asNobody(), REQUEST), request()));
  });

  it('lets only admins read, triage and delete requests', async () => {
    await seed({ [REQUEST]: request() });
    await assertFails(getDoc(doc(asTeacher(), REQUEST)));
    await assertFails(getDocs(collection(asTeacher(), 'rollout_requests')));
    await assertFails(
      updateDoc(doc(asTeacher(), REQUEST), { status: 'approved' })
    );
    await assertFails(deleteDoc(doc(asTeacher(), REQUEST)));
    await assertSucceeds(getDoc(doc(asAdmin(), REQUEST)));
    await assertSucceeds(getDocs(collection(asAdmin(), 'rollout_requests')));
    await assertSucceeds(
      updateDoc(doc(asAdmin(), REQUEST), { status: 'contacted' })
    );
    await assertSucceeds(deleteDoc(doc(asAdmin(), REQUEST)));
  });
});

describe('support_start_holds', () => {
  const OWN = `support_start_holds/${STUDENT_UID}`;
  const OTHER = `support_start_holds/${OTHER_STUDENT_UID}`;

  beforeEach(() =>
    seed({
      [OWN]: { classes: { 'class-1': true }, started: {} },
      [OTHER]: { classes: { 'class-1': true }, started: {} },
    })
  );

  it('lets a held student read their own hold, SSO or PIN', async () => {
    await assertSucceeds(getDoc(doc(asStudent(), OWN)));
    await assertSucceeds(getDoc(doc(asPinStudent(), OWN)));
  });

  it("refuses another student's hold", async () => {
    await assertFails(getDoc(doc(asStudent(), OTHER)));
    await assertFails(getDoc(doc(asPinStudent(), OTHER)));
  });

  it('refuses any caller whose uid is not the doc id, admins included, and list queries', async () => {
    await assertFails(getDoc(doc(asTeacher(), OWN)));
    await assertFails(getDoc(doc(asAdmin(), OWN)));
    await assertFails(getDocs(collection(asAdmin(), 'support_start_holds')));
    await assertFails(getDocs(collection(asStudent(), 'support_start_holds')));
  });

  it('refuses every client write, own hold or admin', async () => {
    await assertFails(updateDoc(doc(asStudent(), OWN), { started: {} }));
    await assertFails(deleteDoc(doc(asStudent(), OWN)));
    await assertFails(
      setDoc(doc(asStudent('student-3'), 'support_start_holds/student-3'), {
        classes: {},
      })
    );
    await assertFails(deleteDoc(doc(asAdmin(), OWN)));
  });
});

describe('lunch_menus', () => {
  const MENU = 'lunch_menus/orono-intermediate';

  beforeEach(() => seed({ [MENU]: { days: [] } }));

  it('lets any signed-in user read and list menus', async () => {
    await assertSucceeds(getDoc(doc(asTeacher(), MENU)));
    await assertSucceeds(getDoc(doc(asStudent(), MENU)));
    await assertSucceeds(getDoc(doc(asAnonymous(), MENU)));
    await assertSucceeds(getDocs(collection(asTeacher(), 'lunch_menus')));
  });

  it('refuses a signed-out caller', async () => {
    await assertFails(getDoc(doc(asNobody(), MENU)));
  });

  it('refuses every client write, even from an admin', async () => {
    await assertFails(setDoc(doc(asAdmin(), MENU), { days: [1] }));
    await assertFails(
      setDoc(doc(asAdmin(), 'lunch_menus/new-site'), { days: [] })
    );
    await assertFails(deleteDoc(doc(asAdmin(), MENU)));
    await assertFails(updateDoc(doc(asTeacher(), MENU), { days: [1] }));
  });
});
