// Guided Learning PIN and turn-in time, stamped student pointers and View as expiry (Claude Security batch R4).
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

const PROJECT_ID = 'spartboard-gl-pointers-viewas-r4';
const TEACHER = 'r4-teacher';
const OTHER_TEACHER = 'r4-other-teacher';
const STAFF_EMAIL = 'r4-staff@orono.k12.mn.us';
const STUDENT = 'r4-student';
const ANON = 'r4-anon';
const CLASS_A = 'class-a';
const GL = 'guided_learning_sessions/gl-1';
const FC = 'flashcard_sessions/fc-1';
const WR = 'writing_assignment_sessions/ws-1';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const student = () =>
  env
    .authenticatedContext(STUDENT, {
      email: '',
      studentRole: true,
      orgId: 'orono',
      classIds: [CLASS_A],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const anon = () =>
  env
    .authenticatedContext(ANON, {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const staff = (viewAs?: Record<string, unknown>) =>
  env
    .authenticatedContext('r4-staff', {
      email: STAFF_EMAIL,
      email_verified: true,
      firebase: { sign_in_provider: viewAs ? 'custom' : 'google.com' },
      ...(viewAs ? { viewAs } : {}),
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
    await seedDistrictStaff(c.firestore(), [STAFF_EMAIL]);
  });
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), path), data);
  });

describe('a Guided Learning PIN is set once, at an anonymous join (XWLC)', () => {
  const resp = (uid: string, extra: Record<string, unknown> = {}) => ({
    studentAnonymousId: uid,
    sessionId: 'gl-1',
    startedAt: 1000,
    completedAt: null,
    score: null,
    answers: [],
    ...extra,
  });
  beforeEach(() =>
    seed(GL, { teacherUid: TEACHER, classIds: [], status: 'active' })
  );

  it('refuses a PIN on a signed-in student’s response, and keeps one without', async () => {
    const ref = doc(student(), `${GL}/responses/${STUDENT}`);
    await assertFails(setDoc(ref, resp(STUDENT, { pin: '1234' })));
    await assertSucceeds(setDoc(ref, resp(STUDENT)));
    await assertFails(updateDoc(ref, { pin: '1234' }));
    await assertSucceeds(getDoc(ref));
  });

  it('lets an anonymous joiner carry a PIN but never change it', async () => {
    const ref = doc(anon(), `${GL}/responses/${ANON}`);
    await assertSucceeds(setDoc(ref, resp(ANON, { pin: '1234' })));
    await assertFails(updateDoc(ref, { pin: '9999' }));
    await assertSucceeds(updateDoc(ref, { answers: [{ q: 0, a: 'B' }] }));
    await assertSucceeds(getDoc(ref));
  });
});

describe('a Guided Learning turn-in time is near server time (YPom)', () => {
  const ref = () => doc(student(), `${GL}/responses/${STUDENT}`);
  beforeEach(async () => {
    await seed(GL, { teacherUid: TEACHER, classIds: [], status: 'active' });
    await seed(`${GL}/responses/${STUDENT}`, {
      studentAnonymousId: STUDENT,
      sessionId: 'gl-1',
      startedAt: 1000,
      completedAt: null,
      score: null,
      answers: [],
    });
  });

  it('refuses a backdated or future turn-in', async () => {
    await assertFails(updateDoc(ref(), { completedAt: 1 }));
    await assertFails(
      updateDoc(ref(), { completedAt: Date.now() + 60 * 60_000 })
    );
  });

  it('accepts an honest turn-in and reads it back', async () => {
    await assertSucceeds(updateDoc(ref(), { completedAt: Date.now() }));
    await assertSucceeds(getDoc(ref()));
  });
});

describe('a student pointer counts only when the session’s teacher stamped it (LnJHE)', () => {
  const pointer = (sid: string, teacherUid: string, kind: string) =>
    seed(`student_assignments/${STUDENT}/items/${sid}`, {
      kind,
      sessionId: sid,
      teacherUid,
      classId: 'class-other',
      createdAt: 1,
      updatedAt: 1,
    });
  beforeEach(async () => {
    await seed(FC, {
      id: 'fc-1',
      teacherUid: TEACHER,
      setId: 'set-1',
      title: 'Spanish 1',
      kind: 'study',
      cards: [{ id: 'card-1', term: 'hola', definition: 'hello' }],
      classIds: ['class-other'],
      status: 'active',
      createdAt: 1,
    });
    await seed(WR, {
      id: 'ws-1',
      teacherUid: TEACHER,
      title: 'Narrative',
      classIds: ['class-other'],
      status: 'active',
    });
  });
  const progress = {
    classId: CLASS_A,
    cards: { 'card-1': { s: 1, due: 2, c: 1, w: 0 } },
    starred: [],
    round: 1,
    studyMs: 1000,
    modesUsed: ['flashcards'],
    tests: [],
    lastActiveAt: 1,
  };

  it('refuses a pointer another teacher planted', async () => {
    await pointer('fc-1', OTHER_TEACHER, 'quiz');
    await pointer('ws-1', OTHER_TEACHER, 'quiz');
    await assertFails(getDoc(doc(student(), FC)));
    await assertFails(
      setDoc(doc(student(), `${FC}/progress/${STUDENT}`), progress)
    );
    await assertFails(getDoc(doc(student(), WR)));
  });

  it('honours the owner’s pointer', async () => {
    await pointer('fc-1', TEACHER, 'flashcards');
    await pointer('ws-1', TEACHER, 'writing');
    await assertSucceeds(getDoc(doc(student(), FC)));
    await assertSucceeds(
      setDoc(doc(student(), `${FC}/progress/${STUDENT}`), progress)
    );
    await assertSucceeds(getDoc(doc(student(), `${FC}/progress/${STUDENT}`)));
    await assertSucceeds(getDoc(doc(student(), WR)));
  });
});

describe('a View as token stops reading staff data at its exp (U9mm)', () => {
  const SET = 'building_guided_learning/set-1';
  beforeEach(async () => {
    await seed(SET, { title: 'Cells' });
    await seed('view_as_sessions/s1', { startedAt: 1 });
  });

  it('refuses an expired View as token with a staff email', async () => {
    await assertFails(
      getDoc(doc(staff({ sid: 's1', exp: Date.now() - 60_000, ro: true }), SET))
    );
  });

  it('still lets a live View as token and ordinary staff read', async () => {
    await assertSucceeds(
      getDoc(doc(staff({ sid: 's1', exp: Date.now() + 60_000, ro: true }), SET))
    );
    await assertSucceeds(getDoc(doc(staff(), SET)));
  });
});
