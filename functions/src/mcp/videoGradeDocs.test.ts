import { describe, expect, it } from 'vitest';
import { makeStubFirestore, type StubData } from '../testing/stubFirestore';
import { videoSessionSummary } from './resultsTools';

type Ctx = Parameters<typeof videoSessionSummary>[0];

const question = { id: 'v1', type: 'SA', text: 'Why?', points: 4 };
const mark = { pointsAwarded: 3, gradedBy: 't1', gradedAt: 150 };
const open = {
  completedAt: 100,
  completedAttempts: 1,
  score: null,
  answers: [{ questionId: 'v1', answer: 'because', answeredAt: 1 }],
};
const students = [1, 2, 3, 4, 5];

async function summaryOf(shape: 'old' | 'new') {
  const docs: Record<string, StubData> = {
    'video_activity_sessions/va1': {
      teacherUid: 't1',
      publicQuestions: [question],
    },
    'video_activity_sessions/va1/key/answers': { questions: [question] },
  };
  for (const n of students) {
    const base = { ...open, studentUid: `u${n}` };
    docs[`video_activity_sessions/va1/responses/u${n}`] =
      shape === 'old' ? { ...base, grading: { v1: mark } } : base;
    if (shape === 'new')
      docs[`video_activity_sessions/va1/grades/u${n}`] = {
        grading: { v1: mark },
        attempt: 1,
        updatedAt: 200,
      };
  }
  const stub = makeStubFirestore(docs);
  const db = stub.db as unknown as Ctx['db'];
  const snap = await db.doc('video_activity_sessions/va1').get();
  return videoSessionSummary({ db, uid: 't1' }, snap);
}

describe('video results summary grade docs', () => {
  it('reads old-shape and new-shape responses alike', async () => {
    const oldShape = await summaryOf('old');
    expect(oldShape).toMatchObject({ average_percent: 75 });
    expect(await summaryOf('new')).toEqual(oldShape);
  });
});
