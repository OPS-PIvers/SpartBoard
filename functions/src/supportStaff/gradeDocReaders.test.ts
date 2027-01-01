import { describe, it, expect, vi } from 'vitest';

vi.mock('firebase-functions/v2/https', () => ({
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
  onCall: vi.fn(),
}));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import { loadSessionContext } from '../gradebook/gradeIndex';
import { recordPart } from '../plProgress';
import {
  buildCaseloadStudent,
  buildCaseloadWork,
  type CaseloadKind,
} from './caseload';
import { handleRunLive } from './run';
import { schoolYearOf, supportStaffGrantId } from '../shared/supportStaff';

const NOW = Date.UTC(2026, 10, 30, 18);
const AT = NOW - 1000;
const STAFF = 'para@orono.k12.mn.us';
const T = 'teacher-1';
const R = 'roster-1';
const C = 'class-1';
const UID = 'uid-s1';

type Kind = 'quiz' | 'video-activity' | 'guided-learning';

const SESSIONS: Record<Kind, [string, string]> = {
  quiz: ['quiz_sessions', 'quiz_assignments'],
  'video-activity': ['video_activity_sessions', 'video_activity_assignments'],
  'guided-learning': [
    'guided_learning_sessions',
    'guided_learning_assignments',
  ],
};

const written = {
  id: 'w',
  type: 'free-response',
  text: 'Why?',
  correctAnswer: '',
  points: 4,
};

const session: Record<Kind, StubData> = {
  quiz: { publicQuestions: [written], totalQuestions: 1 },
  'video-activity': {
    publicQuestions: [{ ...written, type: 'SA' }],
    questions: [{ ...written, type: 'SA' }],
  },
  'guided-learning': {
    workKind: 'work',
    publicSteps: [{ id: 'w', question: { text: 'Why?' } }],
  },
};

const mark = { pointsAwarded: 3, gradedBy: T, gradedAt: NOW };
const answers = [{ questionId: 'w', answer: 'Because', answeredAt: AT - 1 }];

const submitted: Record<Kind, StubData> = {
  quiz: { status: 'completed', completedAttempts: 1, submittedAt: AT },
  'video-activity': { completedAt: AT, completedAttempts: 1 },
  'guided-learning': { completedAt: AT },
};

const graded: Record<Kind, { own: StubData; doc: StubData }> = {
  quiz: {
    own: { grading: { w: mark } },
    doc: { grading: { w: mark }, attempt: 1, updatedAt: NOW },
  },
  'video-activity': {
    own: { grading: { w: { ...mark, answeredAt: AT - 1 } } },
    doc: {
      grading: { w: { ...mark, answeredAt: AT - 1 } },
      attempt: 1,
      updatedAt: NOW,
    },
  },
  'guided-learning': {
    own: { score: 75 },
    doc: { score: 75, attempt: 0, updatedAt: NOW },
  },
};

type Shape = 'old' | 'new' | 'ungraded';

function seed(kind: Kind, shape: Shape) {
  const [sessions, assignments] = SESSIONS[kind];
  const response: StubData = {
    studentUid: UID,
    staffEmail: STAFF,
    answers,
    ...submitted[kind],
    ...(shape === 'old' ? graded[kind].own : {}),
  };
  const docs: Record<string, StubData> = {
    [`support_staff_grants/${supportStaffGrantId(STAFF, T, R, 's1')}`]: {
      staffEmail: STAFF,
      teacherUid: T,
      rosterId: R,
      classlinkClassId: C,
      studentSourcedId: 's1',
      route: 'teacher',
      approval: 'approved',
      caseloadId: null,
      addedByEmail: 'teacher@orono.k12.mn.us',
      addedAt: NOW - 10 * 86_400_000,
      schoolYear: schoolYearOf(NOW),
    },
    [`users/${T}/rosters/${R}`]: { name: 'Period 3' },
    [`users/${T}/${assignments}/x`]: { createdAt: NOW - 5000 },
    [`${sessions}/x`]: {
      teacherUid: T,
      classIds: [C],
      rosterIds: [R],
      createdAt: NOW - 5000,
      status: 'active',
      ...session[kind],
    },
    [`${sessions}/x/responses/${UID}`]: response,
  };
  if (shape === 'new') docs[`${sessions}/x/grades/${UID}`] = graded[kind].doc;
  return makeStubFirestore(docs);
}

const scorer = (db: Firestore) => async (kind: CaseloadKind, id: string) => {
  const ctx = await loadSessionContext(db, kind, id);
  return ctx
    ? (uid: string, doc: StubData, docId: string) => ctx.score(uid, doc, docId)
    : null;
};

const deps = (db: Firestore) => ({
  now: NOW,
  classLive: () => Promise.resolve(true),
  studentUid: () => UID,
  teacherName: () => Promise.resolve('Ms. Lee'),
  quizQuestions: () => Promise.resolve([written]),
  scorer: scorer(db),
});

const readers: Record<string, (db: Firestore, kind: Kind) => Promise<unknown>> =
  {
    'the work view': async (db, kind) => {
      const res = await buildCaseloadWork(
        db,
        STAFF,
        { teacherUid: T, rosterId: R, kind, sessionId: 'x' },
        deps(db)
      );
      const { percent, awaitingGrade, status, response } = res.rows[0];
      return { percent, awaitingGrade, status, grading: response?.grading };
    },
    'the student view': async (db) => {
      const res = await buildCaseloadStudent(db, STAFF, 's1', deps(db));
      const { percent, awaitingGrade, status } = res.classes[0].work[0];
      return { percent, awaitingGrade, status };
    },
  };

describe.each(Object.keys(readers))('grade docs in %s', (name) => {
  it.each(['quiz', 'video-activity', 'guided-learning'] as const)(
    'scores a %s response the same from the response or the grade doc',
    async (kind) => {
      const read = (shape: Shape) =>
        readers[name](seed(kind, shape).db as unknown as Firestore, kind);
      const old = await read('old');
      expect(old).toMatchObject({ percent: 75, status: 'done' });
      expect(await read('new')).toEqual(old);
      expect(await read('ungraded')).not.toMatchObject({ percent: 75 });
    }
  );
});

describe('grade docs in the live view', () => {
  it('scores a quiz response the same from the response or the grade doc', async () => {
    const read = async (shape: Shape) => {
      const db = seed('quiz', shape).db as unknown as Firestore;
      const live = await handleRunLive(
        db,
        { email: STAFF, name: 'Para', uid: 'staff-1' },
        {
          teacherUid: T,
          rosterId: R,
          kind: 'quiz',
          sessionId: 'x',
          studentSourcedId: 's1',
        },
        {
          ...deps(db),
          featureOn: () => Promise.resolve(true),
          timeMultiplier: () => Promise.resolve(undefined),
        }
      );
      return { percent: live.row.percent, grading: live.response?.grading };
    };
    const old = await read('old');
    expect(old).toEqual({ percent: 75, grading: { w: mark } });
    expect(await read('new')).toEqual(old);
    expect(await read('ungraded')).toEqual({
      percent: null,
      grading: undefined,
    });
  });
});

describe('grade docs in a professional learning score Part', () => {
  it.each(['quiz', 'video-activity'] as const)(
    'passes a %s Part the same from the response or the grade doc',
    async (kind) => {
      const read = async (shape: Shape) => {
        const stub = seed(kind, shape);
        const db = stub.db as unknown as Firestore;
        await db.doc('pl_modules/m1').set({
          title: 'Data privacy',
          status: 'published',
          catalog: true,
          hours: 1,
          parts: [
            {
              id: 'act',
              kind,
              itemId: 'i1',
              requirement: { kind: 'score', minPercent: 70 },
            },
          ],
          ownerEmail: 'ann@orono.k12.mn.us',
        });
        await db.doc('pl_sessions/m1').set({
          parts: { act: { kind, itemId: 'i1', sessionId: 'x', variant: '' } },
        });
        return recordPart(
          db,
          { email: STAFF, uid: UID, name: 'Para' },
          'm1',
          'act',
          ''
        );
      };
      const old = await read('old');
      expect(old).toMatchObject({ ok: true });
      expect(await read('new')).toEqual(old);
      expect(await read('ungraded')).toMatchObject({ ok: false });
    }
  );
});
