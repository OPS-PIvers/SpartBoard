import { expect, it } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import {
  rescoreClearedPaperResponse,
  SCORE_CLEARED_BY_NEW_SCAN,
} from './paperRescore';
import { makeStubFirestore } from './testing/stubFirestore';

it('rescores a new scan out of the points the assignment synced to', async () => {
  const stub = makeStubFirestore({
    'quiz_sessions/s1': { teacherUid: 't1' },
    'users/t1/quizzes/quiz1': { driveFileId: 'file1' },
    'users/t1/quiz_assignments/s1': {
      quizId: 'quiz1',
      syncedPoints: { version: 2, at: 5, points: { w1: 10 } },
    },
    'quiz_sessions/s1/responses/r1': {
      studentUid: 'r1',
      status: 'completed',
      score: null,
      scoreClearedBy: SCORE_CLEARED_BY_NEW_SCAN,
      answers: [{ questionId: 'w1', answer: 'Because', answeredAt: 1 }],
      grading: { w1: { pointsAwarded: 7.5, pointsMax: 10 } },
    },
  });
  await rescoreClearedPaperResponse(
    {
      db: stub.db as unknown as Firestore,
      now: () => 5,
      getAccessToken: () => Promise.resolve('token'),
      downloadDriveFile: () =>
        Promise.resolve(
          Buffer.from(
            JSON.stringify({
              questions: [{ id: 'w1', type: 'free-response', points: 4 }],
            })
          )
        ),
    },
    's1',
    'r1'
  );
  expect(stub.get('quiz_sessions/s1/responses/r1')).toMatchObject({
    score: 75,
    scorePoints: { earned: 7.5, possible: 10 },
  });
});
