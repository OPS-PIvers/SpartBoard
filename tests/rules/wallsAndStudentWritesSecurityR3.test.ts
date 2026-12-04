// Activity Wall, Mini App, flashcard and PLC link hardening (Claude Security batch R3).
// Requires a running Firestore emulator: pnpm run test:rules

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';

const PROJECT_ID = 'spartboard-walls-student-writes-r3';
const TEACHER = 'r3-teacher';
const TEACHER_EMAIL = 'r3-teacher@orono.k12.mn.us';
const ADMIN_EMAIL = 'r3-admin@orono.k12.mn.us';
const STUDENT = 'r3-student';
const OTHER_STUDENT = 'r3-other-student';
const CLASS_A = 'class-a';
const CLASS_B = 'class-b';
const WALL = `activity_wall_sessions/${TEACHER}_wall`;

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const google = (uid: string, email: string) =>
  env
    .authenticatedContext(uid, {
      email,
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();
const teacher = () => google(TEACHER, TEACHER_EMAIL);
const siteAdmin = () => google('r3-admin', ADMIN_EMAIL);
const student = (uid = STUDENT, classIds = [CLASS_A]) =>
  env
    .authenticatedContext(uid, {
      email: '',
      studentRole: true,
      orgId: 'orono',
      classIds,
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const anon = () =>
  env
    .authenticatedContext('r3-anon', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();

beforeAll(async () => {
  const [h, p] = (process.env.FIRESTORE_EMULATOR_HOST ?? '').split(':');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
      host: h || '127.0.0.1',
      port: p ? Number(p) : 8080,
    },
  });
});
afterAll(async () => {
  await env?.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    await seedDistrictStaff(c.firestore(), [TEACHER_EMAIL, ADMIN_EMAIL]);
    await setDoc(doc(c.firestore(), `admins/${ADMIN_EMAIL}`), { addedAt: 1 });
  });
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), path), data);
  });

const wall = (extra: Record<string, unknown> = {}) => ({
  id: `${TEACHER}_wall`,
  activityId: 'act-1',
  teacherUid: TEACHER,
  layout: 'wall',
  classIds: [CLASS_A],
  allowGuests: false,
  allowComments: true,
  allowLikes: true,
  showNames: true,
  acceptingResponses: true,
  ...extra,
});
const post = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  activityId: 'act-1',
  content: 'Hello',
  submittedAt: 1,
  status: 'approved',
  type: 'text',
  authorUid: STUDENT,
  participantLabel: 'Sam',
  ...extra,
});
const comment = (uid: string, label: string, id = 'c1') => ({
  id,
  submissionId: 'p1',
  parentCommentId: null,
  content: 'Nice',
  participantLabel: label,
  authorUid: uid,
  createdAt: 1,
});

describe('the public gallery is read-only (CApvd)', () => {
  beforeEach(async () => {
    await seed(WALL, wall({ publiclyShared: true }));
    await seed(`${WALL}/submissions/p1`, post());
  });

  it('refuses an anonymous comment when guests are off, but lets it read', async () => {
    await assertFails(
      setDoc(doc(anon(), `${WALL}/comments/c1`), comment('r3-anon', 'Guest'))
    );
    await assertSucceeds(getDoc(doc(anon(), `${WALL}/submissions/p1`)));
  });

  it('still lets an enrolled student and the owner comment', async () => {
    await assertSucceeds(
      setDoc(doc(student(), `${WALL}/comments/c1`), comment(STUDENT, 'Student'))
    );
    await assertSucceeds(
      setDoc(
        doc(teacher(), `${WALL}/comments/c2`),
        comment(TEACHER, 'Ms. R', 'c2')
      )
    );
    await assertSucceeds(getDoc(doc(student(), `${WALL}/comments/c1`)));
  });

  it('lets a guest comment once the wall allows guests, named like their posts', async () => {
    await seed(WALL, wall({ publiclyShared: true, allowGuests: true }));
    await assertSucceeds(
      setDoc(doc(anon(), `${WALL}/comments/c1`), comment('r3-anon', 'Jo'))
    );
    await seed(
      WALL,
      wall({ publiclyShared: true, allowGuests: true, showNames: false })
    );
    await assertFails(
      setDoc(
        doc(anon(), `${WALL}/comments/c2`),
        comment('r3-anon', 'Ms. R', 'c2')
      )
    );
    await assertSucceeds(getDoc(doc(anon(), `${WALL}/comments/c1`)));
  });

  it('lets a signed-in gallery viewer comment only under their own first name', async () => {
    const staff = () => google('r3-staff', 'r3-staff@orono.k12.mn.us');
    const colleague = () =>
      env
        .authenticatedContext('r3-staff', {
          email: 'r3-staff@orono.k12.mn.us',
          email_verified: true,
          name: 'Robin Lee',
          firebase: { sign_in_provider: 'google.com' },
        })
        .firestore();
    await assertSucceeds(
      setDoc(
        doc(colleague(), `${WALL}/comments/c1`),
        comment('r3-staff', 'Robin')
      )
    );
    await assertFails(
      setDoc(
        doc(colleague(), `${WALL}/comments/c2`),
        comment('r3-staff', 'Ms. R', 'c2')
      )
    );
    await assertFails(
      setDoc(
        doc(student(OTHER_STUDENT, [CLASS_B]), `${WALL}/comments/c3`),
        comment(OTHER_STUDENT, 'Ms. R', 'c3')
      )
    );
    await assertSucceeds(getDoc(doc(staff(), `${WALL}/comments/c1`)));
  });
});

describe('archive bookkeeping is server-written (DQKHu part 2)', () => {
  beforeEach(async () => {
    await seed(WALL, wall());
    await seed(
      `${WALL}/submissions/p1`,
      post({
        archiveStatus: 'archived',
        driveFileId: 'f-real',
        driveUrl: 'https://drive.google.com/file/d/f-real/view',
      })
    );
  });

  it('refuses the owner and a site admin, and keeps moderation edits', async () => {
    for (const db of [teacher(), siteAdmin()]) {
      await assertFails(
        updateDoc(doc(db, `${WALL}/submissions/p1`), {
          archiveStatus: 'firebase',
          driveFileId: 'f-planted',
        })
      );
      await assertFails(
        updateDoc(doc(db, `${WALL}/submissions/p1`), { driveFileId: 'f-x' })
      );
      await assertFails(
        updateDoc(doc(db, `${WALL}/submissions/p1`), {
          storageCleanupPending: true,
        })
      );
      await assertSucceeds(
        updateDoc(doc(db, `${WALL}/submissions/p1`), { status: 'pending' })
      );
      await assertSucceeds(getDoc(doc(db, `${WALL}/submissions/p1`)));
    }
  });
});

describe('a mini app submission stays its writer’s own (G2vj)', () => {
  const SESSION = 'mini_app_sessions/m1';
  const SUB = `${SESSION}/submissions/pseudo-1`;
  beforeEach(async () => {
    await seed(SESSION, {
      teacherUid: TEACHER,
      appId: 'app-1',
      appTitle: 'Fractions',
      assignmentName: 'Fractions',
      status: 'active',
      mode: 'submissions',
      submissionsEnabled: true,
      classIds: [CLASS_A],
    });
    await seed(SUB, {
      studentUid: STUDENT,
      submittedAt: 1,
      payload: { score: 3 },
    });
  });

  it('refuses another student writing over it', async () => {
    await assertFails(
      setDoc(doc(student(OTHER_STUDENT), SUB), {
        studentUid: OTHER_STUDENT,
        submittedAt: 2,
        payload: { score: 9 },
      })
    );
    await assertFails(getDoc(doc(student(OTHER_STUDENT), SUB)));
  });

  it('lets the owner resubmit and read it', async () => {
    await assertSucceeds(
      setDoc(doc(student(), SUB), {
        studentUid: STUDENT,
        submittedAt: 2,
        payload: { score: 4 },
      })
    );
    await assertSucceeds(getDoc(doc(student(), SUB)));
  });
});

describe('a flashcard progress class is one of the student’s (RePn)', () => {
  const S = 'flashcard_sessions/fc1';
  const progress = (classId: string) => ({
    classId,
    cards: { 'card-1': { s: 1, due: 2, c: 1, w: 0 } },
    starred: [],
    round: 1,
    studyMs: 1000,
    modesUsed: ['flashcards'],
    tests: [],
    lastActiveAt: 1,
  });
  beforeEach(() =>
    seed(S, {
      id: 'fc1',
      teacherUid: TEACHER,
      setId: 'set-1',
      title: 'Spanish 1',
      kind: 'study',
      cards: [{ id: 'card-1', term: 'hola', definition: 'hello' }],
      classIds: [CLASS_A, CLASS_B],
      classId: CLASS_A,
      status: 'active',
      createdAt: 1,
    })
  );

  it('refuses a class the token does not hold', async () => {
    await assertFails(
      setDoc(doc(student(), `${S}/progress/${STUDENT}`), progress(CLASS_B))
    );
  });

  it('accepts the student’s own class and reads it back', async () => {
    await assertSucceeds(
      setDoc(doc(student(), `${S}/progress/${STUDENT}`), progress(CLASS_A))
    );
    await assertSucceeds(getDoc(doc(student(), `${S}/progress/${STUDENT}`)));
  });
});

describe('a PLC link names one document id (14tDs part 3)', () => {
  const PLC = 'plc-1';
  beforeEach(async () => {
    await seed(`plcs/${PLC}`, {
      name: 'Math',
      leadUid: TEACHER,
      memberUids: [TEACHER],
      memberEmails: [TEACHER_EMAIL],
    });
  });

  it('refuses a syncGroupId that is a path or a reserved id', async () => {
    for (const syncGroupId of ['a/b', '..', '.', '__x__']) {
      await assertFails(
        setDoc(doc(teacher(), 'quiz_sessions/q-r3'), {
          teacherUid: TEACHER,
          status: 'waiting',
          plcId: PLC,
          syncGroupId,
        })
      );
    }
  });

  it('accepts an ordinary syncGroupId and reads the session', async () => {
    await assertSucceeds(
      setDoc(doc(teacher(), 'quiz_sessions/q-r3'), {
        teacherUid: TEACHER,
        status: 'waiting',
        plcId: PLC,
        syncGroupId: '6f1c2b0e-1d2a-4f00-9a5e-2c1b0f9d7e11',
      })
    );
    await assertSucceeds(getDoc(doc(teacher(), 'quiz_sessions/q-r3')));
  });
});
