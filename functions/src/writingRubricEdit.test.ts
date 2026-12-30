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

  it('converts totals and updates the max when total points and the scale change', async () => {
    await edit({ ...rubric(3), totalPoints: 10 });
    expect(store.get(`${RESPONSE}/drafts/2`).grade).toMatchObject({
      pointsAwarded: 8,
      maxPoints: 10,
    });
    expect(store.get(`${RESPONSE}/drafts/2`).feedback.pointsAwarded).toBe(8);
    expect(store.get(RESPONSE).grade).toMatchObject({
      pointsAwarded: 8,
      maxPoints: 10,
    });
  });

  it('follows a percent scale', async () => {
    await edit({ ...rubric(3), scale: [0, 20, 40, 60, 90, 100] });
    expect(store.get(`${RESPONSE}/drafts/2`).grade).toMatchObject({
      pointsAwarded: 4.5,
      maxPoints: 5,
    });
  });

  it('refreshes the grade on shown results', async () => {
    store.set(RESPONSE, {
      ...store.get(RESPONSE),
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-only',
        grade: grade('2'),
      },
    });
    await edit(rubric(4));
    expect(store.get(RESPONSE).resultsOverride).toMatchObject({
      mode: 'shown',
      visibility: 'score-only',
      grade: { pointsAwarded: 5, maxPoints: 6 },
    });
  });

  it('marks the session for the gradebook', async () => {
    await edit(rubric(4));
    expect(store.get(SESSION).rubricRefreshedAt).toBe(50);
  });

  it('counts failed students and retries them from the kept rubric on the next save', async () => {
    const SECOND = `${SESSION}/responses/u2`;
    store.set(SECOND, { latestDraftId: '1' });
    store.set(`${SECOND}/drafts/1`, {
      number: 1,
      feedback: {
        pointsAwarded: 4,
        rubricScores: scores,
        gradedBy: 't1',
        gradedAt: 9,
      },
      grade: grade('1'),
    });
    const real = db.runTransaction.bind(db);
    const spy = vi
      .spyOn(db, 'runTransaction')
      .mockImplementationOnce(real)
      .mockImplementationOnce(real)
      .mockImplementationOnce(() => Promise.reject(new Error('busy')));
    await expect(edit(rubric(4))).resolves.toMatchObject({ scoresFailed: 1 });
    spy.mockRestore();
    expect(store.get(`${SECOND}/drafts/1`).grade.pointsAwarded).toBe(4);
    expect(store.get(SESSION).rubricRescorePending).toHaveLength(1);
    await expect(edit(rubric(4))).resolves.toMatchObject({ scoresFailed: 0 });
    expect(store.get(`${SECOND}/drafts/1`).grade).toMatchObject({
      pointsAwarded: 5,
      maxPoints: 6,
    });
    expect(store.get(`${RESPONSE}/drafts/2`).grade.pointsAwarded).toBe(5);
    expect(store.get(SESSION).rubricRescorePending).toBeUndefined();
  });

  it('refuses out-of-bounds rubrics', async () => {
    const withLevels = (levels: unknown[]): unknown => {
      const next = rubric(3);
      return {
        ...next,
        criteria: [{ ...next.criteria[0], levels }, next.criteria[1]],
      };
    };
    const tooMany = Array.from({ length: 7 }, (_, i) => level(`x${i}`, i));
    for (const bad of [
      withLevels([level('l1', 1), level('l2', 1001)]),
      withLevels(tooMany),
      withLevels([level('l1', 1), level('l1', 2)]),
      withLevels([level('l1', 1)]),
    ])
      await expect(edit(bad)).rejects.toThrow('rubric is invalid.');
    const huge: any = rubric(3);
    huge.criteria[0].guide = {
      examples: Array.from({ length: 50 }, () => 'x'.repeat(5_000)),
    };
    await expect(edit(huge)).rejects.toThrow('rubric is too long.');
    expect(store.get(SESSION).grading.rubricSnapshot).toEqual(rubric(3));
  });

  it('refuses a rubric edit sent with other changes', async () => {
    await expect(
      handleUpdateWritingSession(
        db,
        teacher,
        { sessionId: 'S1', rubric: rubric(4), end: true },
        50
      )
    ).rejects.toThrow('A rubric edit is sent on its own.');
    expect(store.get(SESSION).status).toBe('active');
  });

  it('keeps an entry another save added while this one ran', async () => {
    const other = {
      criteria: [{ id: 'c1', levels: [{ id: 'l1', points: 9 }] }],
    };
    const real = db.runTransaction.bind(db);
    const spy = vi
      .spyOn(db, 'runTransaction')
      .mockImplementationOnce(real)
      .mockImplementationOnce((fn) => {
        const session = store.get(SESSION);
        store.set(SESSION, {
          ...session,
          rubricRescorePending: [...session.rubricRescorePending, other],
        });
        return real(fn);
      });
    await expect(edit(rubric(4))).resolves.toMatchObject({ scoresFailed: 0 });
    spy.mockRestore();
    expect(store.get(SESSION).rubricRescorePending).toEqual([other]);
  });

  it('leaves its entry when the save stops before it finishes', async () => {
    const real = db.runTransaction.bind(db);
    const spy = vi
      .spyOn(db, 'runTransaction')
      .mockImplementationOnce(real)
      .mockImplementationOnce(real)
      .mockImplementationOnce(() => Promise.reject(new Error('stopped')));
    await expect(edit(rubric(4))).rejects.toThrow('stopped');
    spy.mockRestore();
    expect(store.get(SESSION).rubricRescorePending).toEqual([
      {
        criteria: [
          {
            id: 'c1',
            levels: [
              { id: 'l1', points: 1 },
              { id: 'l2', points: 3 },
            ],
          },
          {
            id: 'c2',
            levels: [
              { id: 'm1', points: 1 },
              { id: 'm2', points: 2 },
            ],
          },
        ],
      },
    ]);
  });

  const typedGrade = (pointsAwarded: number, maxPoints: number) => ({
    draftId: '2',
    draftNumber: 2,
    pointsAwarded,
    maxPoints,
    gradedAt: 9,
  });
  const typed = (pointsAwarded: number, maxPoints: number, extra = {}) => {
    const { rubricScores: _scores, ...feedback } = store.get(
      `${RESPONSE}/drafts/2`
    ).feedback;
    void _scores;
    const grade = { ...typedGrade(pointsAwarded, maxPoints), ...extra };
    store.set(`${RESPONSE}/drafts/2`, {
      ...store.get(`${RESPONSE}/drafts/2`),
      feedback: { ...feedback, pointsAwarded, ...extra },
      grade,
    });
    store.set(RESPONSE, { ...store.get(RESPONSE), grade });
  };

  it.each([
    [20, 16],
    [6, 4.8],
  ])(
    'keeps the percent of a typed score when the total becomes %i',
    async (totalPoints, points) => {
      store.set(SESSION, {
        ...store.get(SESSION),
        grading: {
          mode: 'rubric',
          rubricId: 'r1',
          rubricSnapshot: { ...rubric(3), totalPoints: 10 },
        },
      });
      typed(8, 10);
      await edit({ ...rubric(3), totalPoints });
      const expected = { pointsAwarded: points, maxPoints: totalPoints };
      const draft = store.get(`${RESPONSE}/drafts/2`);
      expect(draft.grade).toMatchObject(expected);
      expect(draft.feedback).toMatchObject({
        pointsAwarded: points,
        overallComment: 'Nice',
      });
      expect(draft.feedback.rubricScores).toBeUndefined();
      expect(store.get(RESPONSE).grade).toMatchObject(expected);
      await edit({ ...rubric(3), totalPoints });
      expect(store.get(RESPONSE).grade).toMatchObject(expected);
    }
  );

  it('keeps the percent of a score typed over the picked levels', async () => {
    typed(5, 5, { rubricScores: scores });
    await edit({ ...rubric(3), totalPoints: 20 });
    expect(store.get(RESPONSE).grade).toMatchObject({
      pointsAwarded: 20,
      maxPoints: 20,
    });
  });

  const topLevel = [
    { criterionId: 'c1', levelId: 'l2', points: 3 },
    { criterionId: 'c2', levelId: 'm2', points: 2 },
  ];
  const useTotal = (totalPoints: number) =>
    store.set(SESSION, {
      ...store.get(SESSION),
      grading: {
        mode: 'rubric',
        rubricId: 'r1',
        rubricSnapshot: { ...rubric(3), totalPoints },
      },
    });

  it('keeps a typed score that lands on the raw level sum', async () => {
    useTotal(10);
    typed(2.5, 10, { rubricScores: topLevel });
    await edit({ ...rubric(3), totalPoints: 20 });
    expect(store.get(RESPONSE).grade.pointsAwarded).toBe(5);
    await edit({ ...rubric(3), totalPoints: 20, title: 'Renamed' });
    expect(store.get(RESPONSE).grade).toMatchObject({
      pointsAwarded: 5,
      maxPoints: 20,
    });
  });

  it('keeps a typed score on a retry that still holds the older rubric', async () => {
    useTotal(20);
    store.set(SESSION, {
      ...store.get(SESSION),
      rubricRescorePending: [{ ...rubric(3), totalPoints: 10 }],
    });
    typed(10, 20, { rubricScores: topLevel });
    await edit({ ...rubric(3), totalPoints: 20 });
    expect(store.get(RESPONSE).grade.pointsAwarded).toBe(10);
  });

  it('leaves an excused draft excused', async () => {
    const excused = {
      draftId: '2',
      draftNumber: 2,
      excused: true,
      maxPoints: 5,
      gradedAt: 9,
    };
    store.set(`${RESPONSE}/drafts/2`, {
      ...store.get(`${RESPONSE}/drafts/2`),
      feedback: { excused: true, gradedBy: 't1', gradedAt: 9 },
      grade: excused,
    });
    await edit({ ...rubric(3), totalPoints: 20 });
    expect(store.get(`${RESPONSE}/drafts/2`).grade).toEqual({
      ...excused,
      maxPoints: 20,
    });
  });

  it('clears the samples when the last one is deleted', async () => {
    store.set(RECORD, {
      teacherUid: 't1',
      rubricExamples: { c1: ['Old sample'] },
    });
    const next = rubric(3);
    next.criteria[0].guide = { examples: [] };
    await edit(next);
    expect(store.get(RECORD).rubricExamples).toBeUndefined();
  });

  it('keeps the samples the client never loaded', async () => {
    const saved = { c1: ['Old sample'] };
    store.set(RECORD, { teacherUid: 't1', rubricExamples: saved });
    await edit(rubric(4));
    expect(store.get(RECORD).rubricExamples).toEqual(saved);
  });

  it('drops the samples of a category that is no longer a scoring guide', async () => {
    store.set(RECORD, {
      teacherUid: 't1',
      rubricExamples: { c1: ['Old sample'] },
    });
    const next = rubric(3);
    delete next.criteria[0].guide;
    await edit(next);
    expect(store.get(RECORD).rubricExamples).toBeUndefined();
  });
});
