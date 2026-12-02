// Quiz response hardening (Claude Security batch R1): join shape, clocks, retakes, PIN identity, key fields and server-only archive fields.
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
import {
  Timestamp,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'spartboard-quiz-response-security-r1';
const TEACHER = 'teacher-r1';
const STUDENT = 'student-r1';
const CLASS = 'class-r1';
const QUIZ = 'quiz_sessions/quiz-r1';
const MINE = `${QUIZ}/responses/${STUDENT}`;
const PIN_KEY = `${QUIZ}/responses/pin-period_1-07`;
const VA = 'video_activity_sessions/va-r1';
const GL = 'guided_learning_sessions/gl-r1';

const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const sso = () =>
  env
    .authenticatedContext(STUDENT, {
      email: '',
      studentRole: true,
      classIds: [CLASS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const pinLogin = () =>
  env
    .authenticatedContext(STUDENT, {
      email: '',
      studentRole: true,
      classIds: [CLASS],
      pinLogin: true,
      pinSessionId: 'quiz-r1',
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const anon = () =>
  env
    .authenticatedContext('anon-r1', {
      firebase: { sign_in_provider: 'anonymous' },
    })
    .firestore();
const teacher = () =>
  env
    .authenticatedContext(TEACHER, {
      email: 'teacher-r1@school.edu',
      firebase: { sign_in_provider: 'google.com' },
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
});

const seed = (path: string, data: Record<string, unknown>) =>
  env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), path), data);
  });

const session = (extra: Record<string, unknown> = {}) => ({
  teacherUid: TEACHER,
  status: 'active',
  code: 'R1CODE',
  sessionMode: 'student',
  classIds: [CLASS],
  ...extra,
});
const join = (uid: string, extra: Record<string, unknown> = {}) => ({
  studentUid: uid,
  joinedAt: Date.now(),
  status: 'joined',
  answers: [],
  score: null,
  submittedAt: null,
  completedAttempts: 0,
  preSyncVersion: 0,
  ...extra,
});
const done = (extra: Record<string, unknown> = {}) =>
  join(STUDENT, {
    status: 'completed',
    answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1 }],
    submittedAt: Date.now() - 60_000,
    completedAttempts: 1,
    score: 80,
    ...extra,
  });

describe('join shape (TkJFTZ, Dw6s)', () => {
  beforeEach(() => seed(QUIZ, session()));

  it('accepts the shipped join', async () => {
    await assertSucceeds(setDoc(doc(sso(), MINE), join(STUDENT)));
    await assertSucceeds(getDoc(doc(sso(), MINE)));
  });

  it('refuses a join without a list of answers', async () => {
    const { answers: _a, ...noAnswers } = join(STUDENT);
    await assertFails(setDoc(doc(sso(), MINE), noAnswers));
    await assertFails(
      setDoc(doc(sso(), MINE), join(STUDENT, { answers: 'x' }))
    );
    await assertFails(setDoc(doc(sso(), MINE), join(STUDENT, { answers: {} })));
  });

  it('refuses a join in any state but joined, or with none', async () => {
    for (const status of ['in-progress', 'waiting', 'done', 7]) {
      await assertFails(setDoc(doc(sso(), MINE), join(STUDENT, { status })));
    }
    const { status: _s, ...noStatus } = join(STUDENT);
    await assertFails(setDoc(doc(sso(), MINE), noStatus));
  });

  it('refuses an answers update that is not a list, and keeps a list update working', async () => {
    await seed(MINE, join(STUDENT, { status: 'in-progress' }));
    await assertFails(updateDoc(doc(sso(), MINE), { answers: 'broken' }));
    await assertFails(updateDoc(doc(sso(), MINE), { answers: null }));
    await assertSucceeds(
      updateDoc(doc(sso(), MINE), {
        answers: [{ questionId: 'q1', answer: 'A', answeredAt: 1 }],
      })
    );
  });

  it('lets the teacher read every response', async () => {
    await seed(MINE, join(STUDENT));
    await assertSucceeds(getDoc(doc(teacher(), MINE)));
  });
});

describe('time-limit clock only on a timed self-paced run (Gdfs)', () => {
  it('refuses a clock on an untimed session, at join or later', async () => {
    await seed(QUIZ, session());
    await assertFails(
      setDoc(
        doc(sso(), MINE),
        join(STUDENT, { attemptStartedAt: serverTimestamp() })
      )
    );
    await seed(MINE, join(STUDENT));
    await assertFails(
      updateDoc(doc(sso(), MINE), { attemptStartedAt: serverTimestamp() })
    );
  });

  it('refuses a clock on a teacher-paced session with a time limit', async () => {
    await seed(QUIZ, session({ sessionMode: 'teacher', timeLimitMinutes: 10 }));
    await assertFails(
      setDoc(
        doc(sso(), MINE),
        join(STUDENT, { attemptStartedAt: serverTimestamp() })
      )
    );
  });

  it('still starts the clock on a timed self-paced join and a backfill', async () => {
    await seed(QUIZ, session({ timeLimitMinutes: 10 }));
    await assertSucceeds(
      setDoc(
        doc(sso(), MINE),
        join(STUDENT, { attemptStartedAt: serverTimestamp() })
      )
    );
    await env.clearFirestore();
    await seed(QUIZ, session({ timeLimitMinutes: 10 }));
    await seed(MINE, join(STUDENT));
    await assertSucceeds(
      updateDoc(doc(sso(), MINE), { attemptStartedAt: serverTimestamp() })
    );
  });
});

describe('retakes (P4s3, Js9e8, PD2S)', () => {
  const retake = (extra: Record<string, unknown> = {}) => ({
    status: 'joined',
    answers: [],
    score: null,
    submittedAt: null,
    preSyncVersion: 0,
    lastWriteAt: serverTimestamp(),
    ...extra,
  });

  it('refuses a retake that keeps the earlier score', async () => {
    await seed(QUIZ, session());
    await seed(MINE, done());
    const { score: _s, ...keepsScore } = retake();
    await assertFails(updateDoc(doc(sso(), MINE), keepsScore));
    await assertSucceeds(updateDoc(doc(sso(), MINE), retake()));
  });

  it('refuses a timed retake without a fresh clock', async () => {
    await seed(QUIZ, session({ timeLimitMinutes: 10 }));
    await seed(
      MINE,
      done({
        attemptStartedAt: Timestamp.fromMillis(Date.now() - 40 * 3600_000),
      })
    );
    await assertFails(updateDoc(doc(sso(), MINE), retake()));
    await assertSucceeds(
      updateDoc(
        doc(sso(), MINE),
        retake({ attemptStartedAt: serverTimestamp() })
      )
    );
  });

  it('still lets an untimed retake go without a clock', async () => {
    await seed(QUIZ, session());
    await seed(MINE, done());
    await assertSucceeds(updateDoc(doc(sso(), MINE), retake()));
  });
});

describe('published key fields and scanned pages are server or teacher written (PD2S, RmZMh)', () => {
  beforeEach(() => seed(QUIZ, session()));

  for (const field of [
    'revealedRubricExamples',
    'revealedExplanations',
    'revealedRubrics',
    'paperPages',
  ]) {
    it(`refuses a join carrying ${field}`, async () => {
      await assertFails(
        setDoc(doc(sso(), MINE), join(STUDENT, { [field]: { q1: 'x' } }))
      );
      await assertSucceeds(setDoc(doc(sso(), MINE), join(STUDENT)));
    });
  }
});

describe('a student cannot add scanned pages later (RmZMh)', () => {
  it('refuses a paperPages update and keeps the teacher read', async () => {
    await seed(QUIZ, session());
    await seed(MINE, join(STUDENT, { status: 'in-progress' }));
    await assertFails(
      updateDoc(doc(sso(), MINE), { paperPages: [{ scanId: 'x' }] })
    );
    await assertSucceeds(getDoc(doc(teacher(), MINE)));
  });
});

describe('a uid-keyed seat carries a PIN only from pinLoginV1 (Jg6Gbe)', () => {
  beforeEach(() =>
    seed(QUIZ, session({ rosterIds: ['roster-r1'], periodNames: ['Period 1'] }))
  );

  it('refuses an SSO join that names a PIN', async () => {
    await assertFails(
      setDoc(
        doc(sso(), MINE),
        join(STUDENT, { pin: '07', classPeriod: 'Period 1' })
      )
    );
    await assertSucceeds(setDoc(doc(sso(), MINE), join(STUDENT)));
  });

  it('still seats a PIN-login student with their PIN', async () => {
    await assertSucceeds(
      setDoc(
        doc(pinLogin(), MINE),
        join(STUDENT, { pin: '07', classPeriod: 'Period 1' })
      )
    );
    await assertSucceeds(getDoc(doc(pinLogin(), MINE)));
  });

  it('still seats an anonymous PIN joiner at the PIN key', async () => {
    await seed(QUIZ, session({ classIds: [], periodNames: ['Period 1'] }));
    await assertSucceeds(
      setDoc(
        doc(anon(), PIN_KEY),
        join('anon-r1', { pin: '07', classPeriod: 'Period 1' })
      )
    );
  });

  it('refuses an SSO video activity join that names a PIN', async () => {
    await seed(VA, {
      teacherUid: TEACHER,
      status: 'active',
      mode: 'submissions',
      classIds: [CLASS],
      rosterIds: ['roster-r1'],
    });
    const va = {
      studentUid: STUDENT,
      joinedAt: Date.now(),
      answers: [],
      completedAt: null,
      score: null,
      completedAttempts: 0,
      tabSwitchWarnings: 0,
    };
    await assertFails(
      setDoc(doc(sso(), `${VA}/responses/${STUDENT}`), { ...va, pin: '07' })
    );
    await assertSucceeds(setDoc(doc(sso(), `${VA}/responses/${STUDENT}`), va));
    await assertSucceeds(getDoc(doc(sso(), `${VA}/responses/${STUDENT}`)));
  });
});

describe('archive fields are server-written on video and guided learning responses (Wa9Q)', () => {
  it('refuses the video activity owner planting them, and keeps score publishing', async () => {
    const path = `${VA}/responses/${STUDENT}`;
    await seed(VA, {
      teacherUid: TEACHER,
      status: 'active',
      mode: 'submissions',
      classIds: [CLASS],
    });
    await seed(path, {
      studentUid: STUDENT,
      joinedAt: 1,
      answers: [],
      completedAt: 1,
      score: null,
      completedAttempts: 1,
    });
    await assertFails(
      updateDoc(doc(teacher(), path), { hasStuckArchive: true })
    );
    await assertFails(
      updateDoc(doc(teacher(), path), {
        artifactArchive: { a: { driveFileId: 'x' } },
      })
    );
    await assertSucceeds(updateDoc(doc(teacher(), path), { score: 90 }));
    await assertSucceeds(getDoc(doc(teacher(), path)));
  });

  it('refuses the guided learning owner planting them, and keeps score publishing', async () => {
    const path = `${GL}/responses/${STUDENT}`;
    await seed(GL, {
      teacherUid: TEACHER,
      status: 'active',
      mode: 'submissions',
      classIds: [CLASS],
    });
    await seed(path, {
      sessionId: 'gl-r1',
      studentAnonymousId: STUDENT,
      answers: [],
      score: null,
    });
    await assertFails(
      updateDoc(doc(teacher(), path), { hasStuckArchive: true })
    );
    await assertFails(
      updateDoc(doc(teacher(), path), {
        artifactArchive: { a: { driveFileId: 'x' } },
      })
    );
    await assertSucceeds(updateDoc(doc(teacher(), path), { score: 90 }));
    await assertSucceeds(getDoc(doc(teacher(), path)));
  });
});
