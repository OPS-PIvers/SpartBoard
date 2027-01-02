import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: unknown) => handler,
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

const readDriveJson = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('./mcp/drive', () => ({
  driveTokenFor: () => Promise.resolve('token'),
  readDriveJson,
}));

import type { Firestore } from 'firebase-admin/firestore';
import { makeStubFirestore } from './testing/stubFirestore';
import { syncedGroupHasParticipant } from './syncedGroupTrust';
import { frozenQuizQuestions } from './supportStaff/caseloadCallables';

const teacherQuestions = [{ id: 'q1', correctAnswer: 'A' }];
const plantedQuestions = [{ id: 'q1', correctAnswer: 'B' }];

describe('syncedGroupHasParticipant', () => {
  it('trusts a group only when the uid is one of its participants', () => {
    expect(
      syncedGroupHasParticipant({ participants: { t1: { joinedAt: 1 } } }, 't1')
    ).toBe(true);
    expect(
      syncedGroupHasParticipant(
        { plcId: 'plc-1', participants: { intruder: { joinedAt: 1 } } },
        't1'
      )
    ).toBe(false);
    expect(syncedGroupHasParticipant({ plcId: 'plc-1' }, 't1')).toBe(false);
    expect(syncedGroupHasParticipant(undefined, 't1')).toBe(false);
    expect(syncedGroupHasParticipant({ participants: { '': {} } }, '')).toBe(
      false
    );
  });
});

describe('frozenQuizQuestions', () => {
  const seed = (participants: Record<string, unknown>) =>
    makeStubFirestore({
      'users/t1/quiz_assignments/s1': {},
      'users/t1/quiz_assignments/s1/key/answers': {
        questions: teacherQuestions,
      },
      'quiz_sessions/s1': { teacherUid: 't1', syncGroupId: 'g1' },
      'synced_quizzes/g1': { participants, questions: plantedQuestions },
    }).db as unknown as Firestore;

  it('ignores a synced group the session teacher is not part of', async () => {
    const db = seed({ intruder: { joinedAt: 1 } });
    const questions = await frozenQuizQuestions(db, 't1', 's1', {
      teacherUid: 't1',
      syncGroupId: 'g1',
      publicQuestions: [{ id: 'q1' }],
    });
    expect(questions).toEqual(teacherQuestions);
  });

  it("uses the synced group when the session's teacher participates", async () => {
    const db = seed({ t1: { joinedAt: 1 } });
    const questions = await frozenQuizQuestions(db, 't1', 's1', {
      teacherUid: 't1',
      syncGroupId: 'g1',
    });
    expect(questions).toEqual(plantedQuestions);
  });

  it('uses the points the assignment synced to', async () => {
    const group = makeStubFirestore({
      'users/t1/quiz_assignments/s1': {
        syncedPoints: { q1: { from: [4, 10], to: 10 } },
      },
      'synced_quizzes/g1': {
        participants: { t1: { joinedAt: 1 } },
        questions: [
          { id: 'q1', points: 4 },
          { id: 'q2', points: 4 },
        ],
      },
    }).db as unknown as Firestore;
    await expect(
      frozenQuizQuestions(group, 't1', 's1', {
        teacherUid: 't1',
        syncGroupId: 'g1',
      })
    ).resolves.toEqual([
      { id: 'q1', points: 10 },
      { id: 'q2', points: 4 },
    ]);
  });

  it("uses the synced points on the teacher's own file", async () => {
    readDriveJson.mockResolvedValue({ questions: [{ id: 'q1', points: 4 }] });
    const own = makeStubFirestore({
      'users/t1/quiz_assignments/s1': {
        frozenDriveFileId: 'file1',
        syncedPoints: { q1: { from: [4, 10], to: 10 } },
      },
    }).db as unknown as Firestore;
    await expect(
      frozenQuizQuestions(own, 't1', 's1', { teacherUid: 't1' })
    ).resolves.toEqual([{ id: 'q1', points: 10 }]);
  });
});
