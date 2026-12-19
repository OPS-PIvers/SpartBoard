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
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { withExpressionMargin } from './expressionMargin';

const PROJECT_ID = 'spartboard-quiz-paced-shape';
const TEACHER = 'teacher-paced';
const STUDENT = 'student-paced';
const CLASS = 'class-paced';
const SID = 'sess-paced';
const QUIZ = `quiz_sessions/${SID}`;
const RESP = `${QUIZ}/responses/${STUDENT}`;
const GL = `guided_learning_sessions/gl-1`;
const GL_RESP = `${GL}/responses/${STUDENT}`;
const RULES_PATH = fileURLToPath(
  new URL('../../firestore.rules', import.meta.url)
);

let env: RulesTestEnvironment;

const student = () =>
  env
    .authenticatedContext(STUDENT, {
      email: '',
      studentRole: true,
      classIds: [CLASS],
      firebase: { sign_in_provider: 'custom' },
    })
    .firestore();
const teacher = () =>
  env
    .authenticatedContext(TEACHER, {
      email: 'teacher@orono.k12.mn.us',
      email_verified: true,
    })
    .firestore();

beforeAll(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const [h, p] = host ? host.split(':') : [];
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: withExpressionMargin(
        readFileSync(RULES_PATH, 'utf8'),
        ['match /responses/{responseKey}'],
        5
      ),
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

const entry = (
  q: string,
  answer: string,
  extra: Record<string, unknown> = {}
) => ({
  questionId: q,
  answer,
  answeredAt: 1000,
  status: 'submitted',
  ...extra,
});
const past = Array.from({ length: 40 }, (_, i) => entry(`p${i}`, 'A'));

const pacedSession = (extra: Record<string, unknown> = {}) => ({
  teacherUid: TEACHER,
  status: 'active',
  code: 'PACED1',
  sessionMode: 'teacher',
  classId: CLASS,
  classIds: [CLASS],
  currentQuestionIndex: 1,
  questionPhase: 'answering',
  revealedAnswers: { q1: 'B' },
  ...extra,
});
const pacedResponse = (answers: unknown[]) => ({
  studentUid: STUDENT,
  joinedAt: 1000,
  score: null,
  answers,
  status: 'in-progress',
  submittedAt: null,
  completedAttempts: 0,
  preSyncVersion: 0,
});

describe('paced Review answers lock once revealed (J9fiz)', () => {
  beforeEach(async () => {
    await seed(QUIZ, pacedSession());
    await seed(RESP, pacedResponse([...past, entry('q1', 'A')]));
  });

  it('refuses changing the answer to a revealed question', async () => {
    await assertFails(
      updateDoc(doc(student(), RESP), {
        answers: [...past, entry('q1', 'B')],
        lastWriteAt: serverTimestamp(),
      })
    );
  });

  it('refuses dropping or adding entries for revealed questions', async () => {
    await assertFails(updateDoc(doc(student(), RESP), { answers: [...past] }));
    await assertFails(
      updateDoc(doc(student(), RESP), {
        answers: [entry('q1', 'B'), ...past],
      })
    );
  });

  it('refuses rewriting two entries in one write', async () => {
    await assertFails(
      updateDoc(doc(student(), RESP), {
        answers: [
          ...past.slice(1),
          entry('p0', 'B'),
          entry('q1', 'A'),
          entry('q2', 'C'),
        ],
      })
    );
  });

  it('accepts an answer to the current unrevealed question, and a later change to it', async () => {
    await assertSucceeds(
      updateDoc(doc(student(), RESP), {
        answers: [
          ...past,
          entry('q1', 'A'),
          entry('q2', 'C', { speedBonus: 30 }),
        ],
        lastWriteAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(student(), RESP), {
        answers: [...past, entry('q1', 'A'), entry('q2', 'D')],
      })
    );
  });

  it('refuses any answer while the podium shows the current question', async () => {
    await seed(QUIZ, pacedSession({ questionPhase: 'reviewing' }));
    await assertFails(
      updateDoc(doc(student(), RESP), {
        answers: [...past, entry('q1', 'A'), entry('q2', 'C')],
      })
    );
  });

  it('auto-paced runs lock the same way', async () => {
    await seed(QUIZ, pacedSession({ sessionMode: 'auto' }));
    await assertFails(
      updateDoc(doc(student(), RESP), {
        answers: [...past, entry('q1', 'B')],
      })
    );
  });

  it('self-paced runs still let a student revise an earlier answer', async () => {
    await seed(QUIZ, pacedSession({ sessionMode: 'student' }));
    await assertSucceeds(
      updateDoc(doc(student(), RESP), {
        answers: [...past, entry('q1', 'B')],
      })
    );
  });

  it('the student still reads their own response', async () => {
    await assertSucceeds(getDoc(doc(student(), RESP)));
  });
});

describe('quiz response shape (eGoZa)', () => {
  beforeEach(async () => {
    await seed(
      QUIZ,
      pacedSession({ sessionMode: 'student', revealedAnswers: {} })
    );
  });

  const join = (extra: Record<string, unknown> = {}) => ({
    studentUid: STUDENT,
    joinedAt: 1000,
    status: 'joined',
    answers: [],
    score: null,
    ...extra,
  });

  it('refuses a join with a null answer or a non-string period, and takes a normal one', async () => {
    await assertFails(setDoc(doc(student(), RESP), join({ answers: [null] })));
    await assertFails(
      setDoc(doc(student(), RESP), join({ classPeriod: { x: 1 } }))
    );
    await assertSucceeds(
      setDoc(doc(student(), RESP), join({ classPeriod: 'P1' }))
    );
  });

  it('refuses an update adding a null answer or a map period, and takes a normal answer', async () => {
    await seed(RESP, pacedResponse([entry('q1', 'A')]));
    await assertFails(
      updateDoc(doc(student(), RESP), { answers: [entry('q1', 'A'), null] })
    );
    await assertFails(
      updateDoc(doc(student(), RESP), { classPeriod: { x: 1 } })
    );
    await assertSucceeds(
      updateDoc(doc(student(), RESP), {
        answers: [entry('q1', 'A'), entry('q2', 'B')],
      })
    );
    await assertSucceeds(
      updateDoc(doc(student(), RESP), { classPeriod: 'P2' })
    );
  });
});

describe('Guided Learning response shape (eGoZa)', () => {
  beforeEach(async () => {
    await seed(GL, {
      teacherUid: TEACHER,
      status: 'active',
      classIds: [CLASS],
      classId: CLASS,
      assignmentMode: 'submissions',
    });
  });

  const glDoc = (extra: Record<string, unknown> = {}) => ({
    sessionId: 'gl-1',
    studentAnonymousId: STUDENT,
    answers: [],
    startedAt: 1000,
    completedAt: null,
    score: null,
    ...extra,
  });
  const step = (id: string) => ({ stepId: id, answer: 'A', isCorrect: null });

  it('refuses a create with no answers, a non-list or a null entry', async () => {
    const { answers: _drop, ...noAnswers } = glDoc();
    void _drop;
    await assertFails(setDoc(doc(student(), GL_RESP), noAnswers));
    await assertFails(setDoc(doc(student(), GL_RESP), glDoc({ answers: 'x' })));
    await assertFails(
      setDoc(doc(student(), GL_RESP), glDoc({ answers: [null] }))
    );
    await assertSucceeds(
      setDoc(doc(student(), GL_RESP), glDoc({ answers: [step('s1')] }))
    );
  });

  it('refuses an update adding a null entry, and takes a normal one', async () => {
    await seed(GL_RESP, glDoc({ answers: [step('s1')] }));
    await assertFails(
      updateDoc(doc(student(), GL_RESP), { answers: [step('s1'), null] })
    );
    await assertSucceeds(
      updateDoc(doc(student(), GL_RESP), { answers: [step('s1'), step('s2')] })
    );
    await assertSucceeds(getDoc(doc(student(), GL_RESP)));
  });

  it('the teacher still reads the responses', async () => {
    await seed(GL_RESP, glDoc({ answers: [step('s1')] }));
    await assertSucceeds(getDoc(doc(teacher(), GL_RESP)));
  });
});
