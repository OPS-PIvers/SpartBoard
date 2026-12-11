// global_permissions/substitute-sharing gates sub share and launched-run reads with the server's targeting; hosts keep theirs.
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
const LEGACY_SHARE_ID = 'legacy-share-sw';
const SESSION_ID = 'session-sw';
const FOCUS_ID = 'focus-sw';
const LEGACY_FOCUS_ID = 'focus-legacy-sw';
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
const SUB_EMAIL_CAPS = 'Sub.SW@orono.k12.mn.us';
const asSubCaps = () => as(SUB_UID, SUB_EMAIL_CAPS);

type Db = ReturnType<typeof asSub>;

type SwitchState =
  | 'missing'
  | 'on'
  | 'off'
  | 'admin-only'
  | 'beta'
  | 'beta-with-sub'
  | 'excluded'
  | 'excluded-mixed-case'
  | 'partial-rollout'
  | 'partial-rollout-with-sub'
  | 'null-rollout'
  | 'beta-mixed-case'
  | 'buildings-with-sub'
  | 'buildings-without-sub'
  | 'buildings-legacy-profile';

const SWITCH_DOCS: Record<Exclude<SwitchState, 'missing'>, object> = {
  on: { enabled: true, accessLevel: 'public' },
  off: { enabled: false, accessLevel: 'public' },
  'admin-only': { enabled: true, accessLevel: 'admin' },
  beta: { enabled: true, accessLevel: 'beta', betaUsers: [TEACHER_EMAIL] },
  'beta-with-sub': {
    enabled: true,
    accessLevel: 'beta',
    betaUsers: [SUB_EMAIL],
  },
  excluded: {
    enabled: true,
    accessLevel: 'public',
    betaUsers: [SUB_EMAIL],
    excludedUsers: [SUB_EMAIL, ADMIN_EMAIL],
  },
  'excluded-mixed-case': {
    enabled: true,
    accessLevel: 'public',
    excludedUsers: ['Sub.SW@orono.k12.mn.us'],
  },
  'partial-rollout': {
    enabled: true,
    accessLevel: 'public',
    rolloutPercent: 50,
  },
  'partial-rollout-with-sub': {
    enabled: true,
    accessLevel: 'public',
    rolloutPercent: 50,
    betaUsers: [SUB_EMAIL],
  },
  'null-rollout': {
    enabled: true,
    accessLevel: 'public',
    rolloutPercent: null,
  },
  'beta-mixed-case': {
    enabled: true,
    accessLevel: 'beta',
    betaUsers: [SUB_EMAIL.toUpperCase()],
  },
  'buildings-with-sub': {
    enabled: true,
    accessLevel: 'public',
    buildings: ['high'],
  },
  'buildings-legacy-profile': {
    enabled: true,
    accessLevel: 'public',
    buildings: ['schumann'],
  },
  'buildings-without-sub': {
    enabled: true,
    accessLevel: 'public',
    buildings: ['middle'],
  },
};

async function setSwitch(state: SwitchState): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const ref = doc(ctx.firestore(), SWITCH);
    if (state === 'missing') await deleteDoc(ref);
    else await setDoc(ref, SWITCH_DOCS[state]);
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
    kind: 'focus session',
    read: (db) => getDoc(doc(db, `focus_sessions/${FOCUS_ID}`)),
  },
  {
    kind: 'focus session student',
    read: (db) =>
      getDoc(doc(db, `focus_sessions/${FOCUS_ID}/students/${STUDENT_UID}`)),
  },
  {
    kind: 'legacy-stamped focus session',
    read: (db) => getDoc(doc(db, `focus_sessions/${LEGACY_FOCUS_ID}`)),
  },
  {
    kind: 'launched guided learning progress',
    read: (db) =>
      getDoc(
        doc(
          db,
          `guided_learning_sessions/${SESSION_ID}/progress/${STUDENT_UID}`
        )
      ),
  },
  {
    kind: 'launched flashcards progress',
    read: (db) =>
      getDoc(
        doc(db, `flashcard_sessions/${SESSION_ID}/progress/${STUDENT_UID}`)
      ),
  },
  {
    kind: 'legacy board share',
    read: (db) => getDoc(doc(db, `shared_boards/${LEGACY_SHARE_ID}`)),
  },
  {
    kind: 'legacy board share list',
    read: (db) =>
      getDocs(
        query(
          collection(db, 'shared_boards'),
          where('intendedMode', '==', 'substitute')
        )
      ),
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
    await setDoc(doc(db, `users/${SUB_UID}/userProfile/profile`), {
      selectedBuildings: ['high', 'schumann-elementary'],
    });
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
      subEmails: [SUB_EMAIL, ADMIN_EMAIL],
    });
    await setDoc(doc(db, `shared_boards/${LEGACY_SHARE_ID}`), {
      originalAuthor: TEACHER_UID,
      intendedMode: 'substitute',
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
    const run = {
      id: SESSION_ID,
      teacherUid: TEACHER_UID,
      status: 'active',
      classIds: [],
      subMonitorUids: [SUB_UID, ADMIN_UID],
      subMonitorUntil: FUTURE,
      launchedBy: { uid: SUB_UID, email: SUB_EMAIL, shareId: SHARE_ID },
    };
    await setDoc(doc(db, `quiz_sessions/${SESSION_ID}`), {
      ...run,
      quizId: 'q1',
    });
    await setDoc(
      doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`),
      { studentUid: STUDENT_UID, score: 3 }
    );
    await setDoc(doc(db, `guided_learning_sessions/${SESSION_ID}`), {
      ...run,
      setId: 'gl1',
    });
    await setDoc(
      doc(db, `guided_learning_sessions/${SESSION_ID}/progress/${STUDENT_UID}`),
      { stepIndex: 2 }
    );
    await setDoc(doc(db, `flashcard_sessions/${SESSION_ID}`), {
      ...run,
      setId: 'fc1',
      kind: 'check',
      cards: [{ term: 'a', definition: 'b' }],
    });
    await setDoc(
      doc(db, `flashcard_sessions/${SESSION_ID}/progress/${STUDENT_UID}`),
      { classId: 'class-A', round: 1 }
    );
    const focus = {
      teacherUid: TEACHER_UID,
      teacherUids: [TEACHER_UID],
      studentUids: [STUDENT_UID],
      subMonitorUids: [SUB_UID, ADMIN_UID],
      subMonitorUntil: FUTURE,
    };
    await setDoc(doc(db, `focus_sessions/${FOCUS_ID}`), {
      ...focus,
      subMonitorShares: { [SUB_UID]: SHARE_ID, [ADMIN_UID]: SHARE_ID },
    });
    await setDoc(
      doc(db, `focus_sessions/${FOCUS_ID}/students/${STUDENT_UID}`),
      { status: 'on-task' }
    );
    // A pre-AB-97 stamp names no share.
    await setDoc(doc(db, `focus_sessions/${LEGACY_FOCUS_ID}`), focus);
  });
}, 60_000);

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

  describe('open to a Beta list without the sub', () => {
    beforeEach(() => setSwitch('beta'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }
  });

  describe('open to a Beta list naming the sub', () => {
    beforeEach(() => setSwitch('beta-with-sub'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('Public with the sub on the exclude list', () => {
    beforeEach(() => setSwitch('excluded'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }

    it('denies an excluded admin the focus run they launched as a sub', async () => {
      const db = asAdmin();
      await assertFails(getDoc(doc(db, `focus_sessions/${FOCUS_ID}`)));
      await assertFails(
        getDoc(doc(db, `focus_sessions/${FOCUS_ID}/students/${STUDENT_UID}`))
      );
    });
  });

  describe('Public with the sub on the exclude list, signed in with capitals', () => {
    beforeEach(() => setSwitch('excluded'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSubCaps()));
      });
    }
  });

  // Rules can't lower-case a list, so a stored mixed-case entry misses; the editor and lowercase-excluded-users.mjs store it lower-case.
  describe('Public with the sub excluded by a legacy mixed-case entry', () => {
    beforeEach(() => setSwitch('excluded-mixed-case'));
    for (const { kind, read } of READS) {
      it(`still lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('switched on, the sub signed in with capitals', () => {
    beforeEach(() => setSwitch('on'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSubCaps()));
      });
    }
  });

  describe('Public at a partial rollout', () => {
    beforeEach(() => setSwitch('partial-rollout'));
    for (const { kind, read } of READS) {
      it(`denies a sub off the Beta list the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }
  });

  describe('Public at a partial rollout with the sub on the Beta list', () => {
    beforeEach(() => setSwitch('partial-rollout-with-sub'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('Public with a stored null rollout percent', () => {
    beforeEach(() => setSwitch('null-rollout'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('Beta list naming the sub in other letter case', () => {
    beforeEach(() => setSwitch('beta-mixed-case'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}, as the server now does`, async () => {
        await assertFails(read(asSub()));
      });
    }
  });

  describe('limited to a building the sub profile names', () => {
    beforeEach(() => setSwitch('buildings-with-sub'));
    for (const { kind, read } of READS) {
      it(`lets the sub read the ${kind}`, async () => {
        await assertSucceeds(read(asSub()));
      });
    }
  });

  describe('limited to a building the sub profile names only by a legacy id', () => {
    beforeEach(() => setSwitch('buildings-legacy-profile'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }
  });

  describe('limited to a building the sub profile does not name', () => {
    beforeEach(() => setSwitch('buildings-without-sub'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }

    it('lets an admin read the focus run they launched as a sub', async () => {
      const db = asAdmin();
      await assertSucceeds(getDoc(doc(db, `focus_sessions/${FOCUS_ID}`)));
      await assertSucceeds(
        getDoc(doc(db, `focus_sessions/${FOCUS_ID}/students/${STUDENT_UID}`))
      );
    });
  });

  describe('set to Admin only', () => {
    beforeEach(() => setSwitch('admin-only'));
    for (const { kind, read } of READS) {
      it(`denies the sub the ${kind}`, async () => {
        await assertFails(read(asSub()));
      });
    }

    it('lets an admin read the run they launched as a sub', async () => {
      const db = asAdmin();
      await assertSucceeds(
        getDoc(doc(db, `quiz_sessions/${SESSION_ID}/responses/${STUDENT_UID}`))
      );
      await assertSucceeds(
        getDoc(
          doc(db, `flashcard_sessions/${SESSION_ID}/progress/${STUDENT_UID}`)
        )
      );
      await assertSucceeds(getDoc(doc(db, `focus_sessions/${FOCUS_ID}`)));
      await assertSucceeds(
        getDoc(doc(db, `focus_sessions/${FOCUS_ID}/students/${STUDENT_UID}`))
      );
    });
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
      await assertSucceeds(getDoc(doc(db, `focus_sessions/${FOCUS_ID}`)));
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
