/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- in-memory store rows. */
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({ firestore: () => ({}) }));
vi.mock('firebase-admin/firestore', async () => {
  const fakes = await import('./writingTestFakes');
  return {
    FieldValue: {
      delete: () => fakes.DELETE,
      serverTimestamp: () => fakes.SERVER_TS,
    },
  };
});

import { fakeFirestore } from './writingTestFakes';
import { handleUpdateWritingSession } from './writingSessions';

const store = new Map<string, any>();
const db = fakeFirestore(store);
const teacher = { uid: 't1', staff: true, email: 't@school.org' };
const SESSION = 'writing_assignment_sessions/S1';
const RECORD = 'users/t1/writing_assignment_records/S1';
const RESPONSE = `${SESSION}/responses/u1`;

const level = (id: string, points: number) => ({ id, label: id, points });
const rubric = (top: number) => ({
  id: 'r1',
  title: 'Essay',
  createdAt: 5,
  updatedAt: 5,
  criteria: [
    {
      id: 'c1',
      name: 'Ideas',
      levels: [level('l1', 1), level('l2', top)],
      guide: {},
    },
    { id: 'c2', name: 'Style', levels: [level('m1', 1), level('m2', 2)] },
  ],
});
const scores = [
  { criterionId: 'c1', levelId: 'l2', points: 3, note: 'Strong' },
  { criterionId: 'c2', levelId: 'm1', points: 1 },
];
const grade = (draftId: string) => ({
  draftId,
  draftNumber: Number(draftId),
  pointsAwarded: 4,
  maxPoints: 5,
  rubricScores: scores,
  gradedAt: 9,
});

const edit = (next: unknown, caller: any = teacher) =>
  handleUpdateWritingSession(db, caller, { sessionId: 'S1', rubric: next }, 50);

beforeEach(() => {
  store.clear();
  store.set(SESSION, {
    teacherUid: 't1',
    status: 'active',
    grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: rubric(3) },
  });
  store.set(RECORD, { teacherUid: 't1' });
  store.set(RESPONSE, {
    latestDraftId: '2',
    returnedAt: 20,
    grade: grade('2'),
  });
  store.set(`${RESPONSE}/drafts/2`, {
    number: 2,
    prevDraftId: '1',
    returnedAt: 20,
    feedback: {
      pointsAwarded: 4,
      rubricScores: scores,
      overallComment: 'Nice',
      gradedBy: 't1',
      gradedAt: 9,
    },
    grade: grade('2'),
  });
  store.set(`${RESPONSE}/drafts/1`, {
    number: 1,
    feedback: { overallComment: 'Keep going', gradedBy: 't1', gradedAt: 3 },
  });
});

describe('updateWritingSessionV1 rubric edit', () => {
  it('swaps the snapshot and moves saved scores at a changed level', async () => {
    const next = rubric(4);
    next.criteria[0].guide = { examples: ['A sample'] };
    await expect(edit(next)).resolves.toEqual({
      updated: true,
      rubricSaved: true,
      scoresFailed: 0,
    });
    const snapshot = store.get(SESSION).grading.rubricSnapshot;
    expect(snapshot.criteria[0].levels[1].points).toBe(4);
    expect(snapshot.criteria[0].guide).toEqual({});
    expect(snapshot.updatedAt).toBe(50);
    expect(store.get(RECORD).rubricExamples).toEqual({ c1: ['A sample'] });
    const draft = store.get(`${RESPONSE}/drafts/2`);
    expect(draft.feedback).toMatchObject({
      pointsAwarded: 5,
      overallComment: 'Nice',
      rubricScores: [
        { criterionId: 'c1', levelId: 'l2', points: 4, note: 'Strong' },
        { criterionId: 'c2', levelId: 'm1', points: 1 },
      ],
    });
    expect(draft.grade).toMatchObject({ pointsAwarded: 5, maxPoints: 6 });
    expect(store.get(RESPONSE).grade).toMatchObject({
      pointsAwarded: 5,
      maxPoints: 6,
    });
    expect(store.get(`${RESPONSE}/drafts/1`).feedback).toEqual({
      overallComment: 'Keep going',
      gradedBy: 't1',
      gradedAt: 3,
    });
  });

  it('refuses a rubric with different categories', async () => {
    const next = rubric(4);
    next.criteria[1].id = 'c9';
    await expect(edit(next)).rejects.toThrow(
      'An edited rubric keeps the same categories.'
    );
    expect(store.get(SESSION).grading.rubricSnapshot).toEqual(rubric(3));
  });

  it("refuses another teacher's assignment and a session without a rubric", async () => {
    await expect(edit(rubric(4), { ...teacher, uid: 't2' })).rejects.toThrow(
      'Not your assignment.'
    );
    store.set(SESSION, {
      teacherUid: 't1',
      grading: { mode: 'points', points: 10 },
    });
    await expect(edit(rubric(4))).rejects.toThrow(
      'This assignment has no rubric.'
    );
  });

  it('leaves scores alone when only the wording changes', async () => {
    const next = rubric(3);
    next.criteria[0].name = 'Big ideas';
    await edit(next);
    expect(store.get(SESSION).grading.rubricSnapshot.criteria[0].name).toBe(
      'Big ideas'
    );
    expect(store.get(`${RESPONSE}/drafts/2`).grade).toEqual(grade('2'));
    expect(store.get(RESPONSE).grade).toEqual(grade('2'));
  });
});
