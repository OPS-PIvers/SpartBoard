// With global_permissions/substitute-sharing off, subs lose share and launched-run reads; hosts and admins keep theirs.
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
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
  where,
} from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-sub-sharing-switch-test';
const TEACHER_UID = 'teacher-uid-sw';
const TEACHER_EMAIL = 'teacher.sw@orono.k12.mn.us';
const SUB_UID = 'sub-uid-sw';
const SUB_EMAIL = 'sub.sw@orono.k12.mn.us';
const ADMIN_UID = 'admin-uid-sw';
const ADMIN_EMAIL = 'admin.sw@orono.k12.mn.us';
const STUDENT_UID = 'student-uid-sw';
const SHARE_ID = 'share-sw';
const SESSION_ID = 'session-sw';
const FUTURE = 4_000_000_000_000;
const SWITCH = 'global_permissions/substitute-sharing';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let testEnv: RulesTestEnvironment;

const as = (uid: string, email: string) =>
  testEnv
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const asSub = () => as(SUB_UID, SUB_EMAIL);
const asTeacher = () => as(TEACHER_UID, TEACHER_EMAIL);
const asAdmin = () => as(ADMIN_UID, ADMIN_EMAIL);

type Db = ReturnType<typeof asSub>;

async function setSwitch(state: 'missing' | 'on' | 'off'): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const ref = doc(ctx.firestore(), SWITCH);
    if (state === 'missing') await deleteDoc(ref);
    else await setDoc(ref, { enabled: state === 'on' });
  });
}

const READS: { kind: string; read: (db: Db) => Promise<unknown> }[] = [
  {
    kind: 'launched quiz run responses',
    read: (db) =>
      getDoc(doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`)),
  },
  {
    kind: 'share doc',
    read: (db) => getDoc(doc(db, `shared_collections/${SHARE_ID}`)),
  },
  {
    kind: 'substitute share list',
    read: (db) =>
      getDocs(
        query(
          collection(db, 'shared_collections'),
          where('intendedMode', '==', 'substitute')
        )
      ),
  },
  {
    kind: 'share board snapshot',
    read: (db) =>
      getDoc(doc(db, `shared_collections/${SHARE_ID}/boards/board-1`)),
  },
  {
    kind: 'share answer key',
    read: (db) =>
      getDoc(doc(db, `shared_collections/${SHARE_ID}/keys/quiz_q1`)),
  },
];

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
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await seedDistrictStaff(db, [TEACHER_EMAIL, SUB_EMAIL, ADMIN_EMAIL]);
    await setDoc(doc(db, `admins/${ADMIN_EMAIL}`), { email: ADMIN_EMAIL });
    await setDoc(doc(db, 'admin_settings/sub_launch_as_teacher'), {
      enabled: true,
    });
    await setDoc(doc(db, `shared_collections/${SHARE_ID}`), {
      hostUid: TEACHER_UID,
      intendedMode: 'substitute',
      boardIds: ['board-1'],
      collection: { name: 'Sub plans', id: 'col-1' },
      buildingId: 'ohs',
      expiresAt: FUTURE,
      subEmails: [SUB_EMAIL],
    });
    await setDoc(doc(db, `shared_collections/${SHARE_ID}/boards/board-1`), {
      boardId: 'board-1',
    });
    await setDoc(doc(db, `shared_collections/${SHARE_ID}/keys/quiz_q1`), {
      kind: 'quiz',
    });
    await setDoc(doc(db, `quiz_sessions/${SESSION_ID}`), {
      id: SESSION_ID,
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [],
      quizId: 'q1',
      subMonitorUids: [SUB_UID],
      subMonitorUntil: FUTURE,
      launchedBy: { uid: SUB_UID, email: SUB_EMAIL, shareId: SHARE_ID },
    });
    await setDoc(
      doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`),
      { studentUid: STUDENT_UID, score: 3 }
    );
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

describe('substitute sharing switch', () => {
  describe('with no saved switch doc (on by default)', () => {
    beforeEach(() => setSwitch('missing'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('switched on', () => {
    beforeEach(() => setSwitch('on'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('switched off', () => {
    beforeEach(() => setSwitch('off'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }

    it('keeps the host reading their share and their own run', async () => {
      const db = asTeacher();
      await assertSucceeds(getDoc(doc(db, `shared_collections/${SHARE_ID}`)));
      await assertSucceeds(
        getDoc(doc(db, `shared_collections/${SHARE_ID}/keys/quiz_q1`))
      );
      await assertSucceeds(
        getDoc(doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`))
      );
    });

    it('keeps an admin reading the share', async () => {
      const db = asAdmin();
      await assertSucceeds(getDoc(doc(db, `shared_collections/${SHARE_ID}`)));
      await assertSucceeds(
        getDoc(doc(db, `shared_collections/${SHARE_ID}/boards/board-1`))
      );
    });
  });
});
