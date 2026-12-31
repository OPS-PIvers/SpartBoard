import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  assertSucceeds,
  assertFails,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { seedDistrictStaff } from './districtStaffSeed';
import { startFirestoreRulesEnv } from './firestoreRulesEnv';

const TEACHER_UID = 'assign-batch-teacher';
const TEACHER_EMAIL = 'assign.batch@orono.k12.mn.us';
const PLC_ID = 'assign-batch-plc';

let testEnv: RulesTestEnvironment;

const asTeacher = () =>
  testEnv
    .authenticatedContext(TEACHER_UID, {
      email: TEACHER_EMAIL,
      email_verified: true,
      studentRole: false,
      classIds: [],
      firebase: { sign_in_provider: 'google.com' },
    })
    .firestore();

beforeAll(async () => {
  testEnv = await startFirestoreRulesEnv();
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await seedDistrictStaff(ctx.firestore(), [TEACHER_EMAIL]);
    await setDoc(doc(ctx.firestore(), 'plcs', PLC_ID), {
      name: 'Assign batch PLC',
      leadUid: TEACHER_UID,
      memberUids: [TEACHER_UID],
    });
  });
});

afterAll(async () => {
  await testEnv?.cleanup();
});

function assignBatch(
  sessionId: string,
  code: string,
  opts: {
    plc: boolean;
    perPeriod: boolean;
    scoreKey: boolean;
    modified?: boolean;
  }
) {
  const db = asTeacher();
  const now = 1000;
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', TEACHER_UID, 'quiz_assignments', sessionId), {
    id: sessionId,
    teacherUid: TEACHER_UID,
    quizId: 'quiz-1',
    code,
    status: 'active',
    createdAt: now,
  });
  batch.set(doc(db, 'quiz_sessions', sessionId), {
    teacherUid: TEACHER_UID,
    code,
    status: 'active',
    classIds: ['period-1', 'period-2'],
    publicQuestions: opts.perPeriod ? [] : [{ id: 'q1' }],
    ...(opts.perPeriod
      ? {
          accessMode: 'perPeriod',
          periodAccess: { 'period-1': { open: false } },
          questionsInContent: true,
        }
      : {}),
    ...(opts.plc
      ? { plcId: PLC_ID, syncGroupId: 'sync-1', plcLinkedAt: now }
      : {}),
  });
  if (opts.scoreKey) {
    batch.set(
      doc(
        db,
        'users',
        TEACHER_UID,
        'quiz_assignments',
        sessionId,
        'key',
        'answers'
      ),
      { questions: [{ id: 'q1', correct: 'a' }] }
    );
  }
  if (opts.perPeriod) {
    batch.set(doc(db, 'quiz_sessions', sessionId, 'content', 'questions'), {
      publicQuestions: [{ id: 'q1' }],
    });
  }
  for (const level of opts.modified ? ['level1', 'level2'] : [])
    batch.set(doc(db, 'quiz_sessions', sessionId, 'modified', level), {
      questions: [{ id: 'q1' }],
    });
  batch.set(doc(db, 'quiz_join_codes', code), {
    teacherUid: TEACHER_UID,
    createdAt: now,
  });
  batch.set(doc(db, 'quiz_join_codes', code, 'sessions', sessionId), {
    sessionId,
    teacherUid: TEACHER_UID,
    createdAt: now,
  });
  return batch.commit();
}

describe('createAssignment batch fits the rules get() budget', () => {
  it('commits the largest shape: PLC link, per-period content and score key', async () => {
    await assertSucceeds(
      assignBatch('assign-plc-full', 'BUDG01', {
        plc: true,
        perPeriod: true,
        scoreKey: true,
      })
    );
  });

  it('commits the largest shape with both modified wording docs', async () => {
    await assertSucceeds(
      assignBatch('assign-plc-modified', 'BUDG06', {
        plc: true,
        perPeriod: true,
        scoreKey: true,
        modified: true,
      })
    );
  });

  it('commits a PLC-linked session without content or key', async () => {
    await assertSucceeds(
      assignBatch('assign-plc-plain', 'BUDG02', {
        plc: true,
        perPeriod: false,
        scoreKey: false,
      })
    );
  });

  it('commits a non-PLC per-period session with a score key', async () => {
    await assertSucceeds(
      assignBatch('assign-solo-full', 'BUDG03', {
        plc: false,
        perPeriod: true,
        scoreKey: true,
      })
    );
  });

  it('commits a plain non-PLC session', async () => {
    await assertSucceeds(
      assignBatch('assign-solo-plain', 'BUDG04', {
        plc: false,
        perPeriod: false,
        scoreKey: false,
      })
    );
  });

  it('still denies the full shape on a code another teacher holds', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'quiz_join_codes', 'BUDG05'), {
        teacherUid: 'someone-else',
        createdAt: 1,
      })
    );
    await assertFails(
      assignBatch('assign-held', 'BUDG05', {
        plc: true,
        perPeriod: true,
        scoreKey: true,
      })
    );
  });
});
