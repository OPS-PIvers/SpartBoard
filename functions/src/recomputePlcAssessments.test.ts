import { afterEach, describe, it, expect, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn(() => 'SERVER_TS') },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import { __setSessionRowDeps } from './gradebook/gradeSessionRow';
import { RosterUnavailableError } from './gradebook/rosterUnavailable';
import {
  liveVideoResponseData,
  parseCompletedResponse,
  parseLocalizedFibAnswers,
  parseServedLanguages,
  parseServedLanguageMap,
  RECOMPUTE_MAX_FAILURES,
  RECOMPUTE_MAX_UNFINISHED,
  recomputeOnePlcAssessment,
  runRecomputePlcAssessments,
  syncedGroupEntitled,
  teacherNamesFromPlc,
} from './recomputePlcAssessments';
import { activePlcMemberUids } from './plcActiveMembers';
import { AGGREGATE_SCHEMA_VERSION } from './plcAssessmentMath';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';
import { isDocumentId } from './utils/ids';

type Db = Parameters<typeof runRecomputePlcAssessments>[0];

const NOW = 1_700_000_000_000;

const publicQuestions = [
  { id: 'q1', type: 'MC', text: 'Capital?', choices: ['Duluth', 'St. Paul'] },
  { id: 'q2', type: 'FIB', text: 'Sum?' },
];

const sourceTarget = {
  id: 'target-sources',
  kind: 'plc',
  ownerId: 'plc-1',
  label: 'Use evidence from sources',
  standardIds: ['mn-ss-2021:6.2.1.1'],
};

function seedPipeline(overrides: Record<string, StubData> = {}) {
  return makeStubFirestore({
    'plcs/plc-1': {
      name: 'English 9',
      memberUids: ['tA', 'tB'],
      members: {
        tA: {
          displayName: 'Ada',
          email: 'a@x',
          role: 'lead',
          status: 'active',
        },
        tB: {
          displayName: 'Bea',
          email: 'b@x',
          role: 'member',
          status: 'active',
        },
      },
    },
    'plcs/plc-1/assessments/grp-1': {
      id: 'grp-1',
      title: 'Unit 4 CFA',
      kind: 'quiz',
      syncGroupId: 'grp-1',
      status: 'active',
      dirtyAt: NOW - 1000,
    },
    'synced_quizzes/grp-1': {
      title: 'Unit 4 CFA',
      plcId: 'plc-1',
      participants: { tA: { joinedAt: 1 } },
      questions: [
        {
          id: 'q1',
          type: 'MC',
          text: 'Capital?',
          correctAnswer: 'St. Paul',
          incorrectAnswers: ['Duluth'],
        },
        { id: 'q2', type: 'FIB', text: 'Sum?', correctAnswer: '4' },
      ],
    },
    'quiz_sessions/sess-a': {
      teacherUid: 'tA',
      quizId: 'quiz-a',
      quizTitle: 'Unit 4 CFA',
      status: 'ended',
      plcId: 'plc-1',
      syncGroupId: 'grp-1',
      scorePublishedAt: NOW - 500,
      publicQuestions,
    },
    'users/tA/quiz_assignments/sess-a': {
      questionSnapshot: [{ id: 'q1', targets: [sourceTarget] }],
    },
    'quiz_sessions/sess-a/responses/r1': {
      studentUid: 'stu-1',
      status: 'completed',
      score: 100,
      classPeriod: 'P1',
      servedQuestionIds: ['q1', 'q2'],
      answers: [
        {
          questionId: 'q1',
          answer: 'St. Paul',
          answeredAt: 1,
          isCorrect: true,
        },
        { questionId: 'q2', answer: '4', answeredAt: 2, isCorrect: true },
      ],
    },
    'quiz_sessions/sess-a/responses/r2': {
      studentUid: 'stu-2',
      status: 'in-progress',
      score: null,
      answers: [{ questionId: 'q1', answer: 'Duluth', answeredAt: 1 }],
    },
    'quiz_sessions/sess-b': {
      teacherUid: 'tB',
      quizId: 'quiz-b',
      quizTitle: 'Unit 4 CFA',
      status: 'active',
      plcId: 'plc-1',
      syncGroupId: 'grp-1',
      publicQuestions,
    },
    'users/tB/quiz_assignments/sess-b': {
      questionSnapshot: [{ id: 'q1', targets: [sourceTarget] }],
    },
    'quiz_sessions/sess-b/responses/r1': {
      studentUid: 'stu-3',
      status: 'completed',
      score: 0,
      classId: 'class-7',
      servedQuestionIds: ['q1'],
      answers: [
        { questionId: 'q1', answer: 'Duluth', answeredAt: 1, isCorrect: false },
      ],
    },
    'quiz_sessions/sess-other': {
      teacherUid: 'tA',
      quizId: 'quiz-z',
      quizTitle: 'Unrelated',
      status: 'ended',
      plcId: 'plc-1',
      syncGroupId: 'grp-9',
      publicQuestions,
    },
    'quiz_sessions/sess-other/responses/r1': {
      studentUid: 'stu-9',
      status: 'completed',
      score: 100,
      answers: [{ questionId: 'q1', answer: 'St. Paul', isCorrect: true }],
    },
    ...overrides,
  });
}

describe('teacherNamesFromPlc', () => {
  it('reads displayName per member uid and tolerates junk', () => {
    const names = teacherNamesFromPlc({
      members: { a: { displayName: 'Ada' }, b: 'junk', c: {} },
    });
    expect(names.get('a')).toBe('Ada');
    expect(names.has('b')).toBe(false);
    expect(names.get('c')).toBe('');
    expect(teacherNamesFromPlc(undefined).size).toBe(0);
    expect(teacherNamesFromPlc({ members: null }).size).toBe(0);
  });
});

describe('activePlcMemberUids and syncedGroupEntitled', () => {
  it('drops removed and non-string uids', () => {
    expect([
      ...activePlcMemberUids({
        memberUids: ['a', 'b', '', 7],
        members: { b: { status: 'removed' }, a: { status: 'active' } },
      }),
    ]).toEqual(['a']);
    expect([...activePlcMemberUids({ members: { a: {} } })]).toEqual([]);
    expect([...activePlcMemberUids(undefined)]).toEqual([]);
  });

  it('entitles only a group a contributing teacher participates in', () => {
    expect(syncedGroupEntitled({ plcId: 'p' }, [])).toBe(false);
    expect(syncedGroupEntitled({ plcId: 'p' }, ['u'])).toBe(false);
    expect(
      syncedGroupEntitled(
        { plcId: 'p', participants: { intruder: { joinedAt: 1 } } },
        ['u']
      )
    ).toBe(false);
    expect(
      syncedGroupEntitled({ participants: { u: { joinedAt: 1 } } }, ['u'])
    ).toBe(true);
    expect(syncedGroupEntitled(undefined, ['u'])).toBe(false);
  });
});

describe('parseCompletedResponse', () => {
  it('normalizes answers and coerces score', () => {
    const r = parseCompletedResponse({
      studentUid: 's',
      score: '90',
      classPeriod: '',
      classId: 'c1',
      answers: [
        { questionId: 'q1', answer: 'x', isCorrect: 'yes', status: 'draft' },
        { answer: 'no-id' },
        'garbage',
      ],
      servedQuestionIds: ['q1', 42, ''],
    });
    expect(r.score).toBeNull();
    expect(r.classPeriod).toBeUndefined();
    expect(r.classId).toBe('c1');
    expect(r.servedQuestionIds).toEqual(['q1']);
    expect(r.answers).toEqual([
      {
        questionId: 'q1',
        answer: 'x',
        answeredAt: undefined,
        status: 'draft',
        unresponded: undefined,
        takeIndex: undefined,
      },
    ]);
  });
});

describe('parseCompletedResponse manual grades', () => {
  it('keeps primary-slot pointsAwarded and skips media slots and junk', () => {
    const parsed = parseCompletedResponse({
      answers: [],
      grading: {
        q3: { pointsAwarded: 4, overallComment: 'nice' },
        q6: {
          pointsAwarded: 2,
          rubricScores: [{ criterionId: 'c1', points: 2 }],
        },
        'q3::video': { pointsAwarded: 2 },
        q4: { pointsAwarded: 'x' },
        q5: null,
      },
    });
    expect(parsed.manualGrades).toEqual({
      q3: { pointsAwarded: 4, scoredCriterionIds: [] },
      q6: { pointsAwarded: 2, scoredCriterionIds: ['c1'] },
    });
    expect(
      parseCompletedResponse({ answers: [] }).manualGrades
    ).toBeUndefined();
  });
  it('skips excused marks for quiz and video responses', () => {
    const grading = {
      q1: { pointsAwarded: 0, excused: true },
      q2: { pointsAwarded: 1 },
    };
    expect(
      parseCompletedResponse({ status: 'completed', answers: [], grading })
        .manualGrades
    ).toEqual({ q2: { pointsAwarded: 1, scoredCriterionIds: [] } });
    expect(
      parseCompletedResponse({ completedAt: 1, answers: [], grading })
        .manualGrades
    ).toEqual({ q2: { pointsAwarded: 1, scoredCriterionIds: [] } });
  });

  it('lists excused primary slots so a blank there is not a zero', () => {
    const parsed = parseCompletedResponse({
      answers: [],
      grading: {
        q1: { pointsAwarded: 0, excused: true },
        'q2::addendum': { pointsAwarded: 0, excused: true },
        q3: { pointsAwarded: 1 },
      },
    });
    expect(parsed.excusedQuestionIds).toEqual(['q1']);
    expect(
      parseCompletedResponse({
        answers: [],
        grading: { q3: { pointsAwarded: 1 } },
      })
    ).not.toHaveProperty('excusedQuestionIds');
  });

  it('drops a video short-answer mark left from an earlier attempt', () => {
    const parsed = parseCompletedResponse({
      answers: [
        { questionId: 'sa1', answer: 'new', answeredAt: 200 },
        { questionId: 'sa2', answer: 'same', answeredAt: 300 },
      ],
      grading: {
        sa1: { pointsAwarded: 1, answeredAt: 100 },
        sa2: { pointsAwarded: 1, answeredAt: 300 },
      },
    });
    expect(Object.keys(parsed.manualGrades ?? {})).toEqual(['sa2']);
  });
});

describe('recomputeOnePlcAssessment with quiz grade docs', () => {
  const aggregateOf = async (overrides: Record<string, StubData>) => {
    const stub = seedPipeline(overrides);
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    return stub.get('plcs/plc-1/aggregates/grp-1');
  };
  const moved = (score: number, attempt = 0): Record<string, StubData> => {
    const base = Object.fromEntries(
      Object.entries(
        seedPipeline().get('quiz_sessions/sess-a/responses/r1') ?? {}
      ).filter(([k]) => k !== 'score')
    );
    return {
      'quiz_sessions/sess-a/responses/r1': base,
      'quiz_sessions/sess-a/grades/r1': { score, attempt, updatedAt: NOW },
    };
  };

  it('gives old-shape and new-shape responses the same aggregate', async () => {
    const oldShape = await aggregateOf({
      'quiz_sessions/sess-a/responses/r1': {
        ...seedPipeline().get('quiz_sessions/sess-a/responses/r1'),
        score: 80,
      },
    });
    expect(oldShape).toMatchObject({ teamAveragePercent: 40 });
    expect(await aggregateOf(moved(80))).toEqual(oldShape);
  });

  it('reads the response when the grade doc is from another attempt', async () => {
    expect(await aggregateOf(moved(80, 3))).toMatchObject({
      teamAveragePercent: 50,
    });
  });
});

describe('recomputeOnePlcAssessment', () => {
  it('writes a pooled aggregate from completed responses and clears dirtyAt', async () => {
    const stub = seedPipeline();
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');

    const agg = stub.get('plcs/plc-1/aggregates/grp-1');
    expect(agg).toMatchObject({
      assessmentId: 'grp-1',
      schemaVersion: AGGREGATE_SCHEMA_VERSION,
      title: 'Unit 4 CFA',
      kind: 'quiz',
      teacherCount: 2,
      studentCount: 2,
      teamAveragePercent: 50,
      scoredStudentCount: 2,
      sessionCount: 2,
      linkedSessionCount: 2,
      publishedSessionCount: 1,
      computedFromSessionIds: ['sess-a', 'sess-b'],
      alignment: 'byId',
      ranAt: 'SERVER_TS',
    });
    const perQuestion = agg!.perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({
      questionId: 'q1',
      answered: 2,
      graded: 2,
      correct: 1,
      servedCount: 2,
      incorrectPercent: 50,
    });
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'St. Paul', count: 1, isCorrect: true },
      { label: 'Duluth', count: 1, isCorrect: false },
    ]);
    expect(perQuestion[1]).toMatchObject({ servedCount: 1 });
    expect(agg!.perTarget).toEqual([
      expect.objectContaining({
        targetId: 'target-sources',
        attempted: 2,
        correctPercent: 50,
        lowSample: true,
      }),
    ]);
    expect(agg!.perStandard).toEqual([
      expect.objectContaining({
        targetId: 'mn-ss-2021:6.2.1.1',
        questionIds: ['q1'],
        attempted: 2,
      }),
    ]);
    expect(agg!.perTeacher).toEqual([
      {
        teacherUid: 'tA',
        teacherName: 'Ada',
        classCount: 1,
        averagePercent: 100,
        studentCount: 1,
      },
      {
        teacherUid: 'tB',
        teacherName: 'Bea',
        classCount: 1,
        averagePercent: 0,
        studentCount: 1,
      },
    ]);
    expect(JSON.stringify(agg)).not.toContain('stu-');
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();
  });

  it('leaves out a class the teacher removed from the quiz', async () => {
    const stub = seedPipeline();
    stub.store.set('quiz_sessions/sess-b', {
      ...stub.get('quiz_sessions/sess-b'),
      classIds: ['class-8'],
      removedClasses: { classIds: ['class-7'], periodNames: [] },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.get('plcs/plc-1/aggregates/grp-1')).toMatchObject({
      studentCount: 1,
      teamAveragePercent: 100,
    });
  });

  it('keeps a student in two classes when one of them is removed', async () => {
    const stub = seedPipeline();
    stub.store.set('quiz_sessions/sess-b', {
      ...stub.get('quiz_sessions/sess-b'),
      classIds: ['class-8'],
      removedClasses: {
        classIds: ['class-7'],
        periodNames: ['Period 7'],
        labeledClassIds: ['class-7'],
      },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.get('plcs/plc-1/aggregates/grp-1')).toMatchObject({
      studentCount: 2,
    });
  });

  it('falls back to session public questions when no synced doc exists', async () => {
    const stub = seedPipeline();
    stub.store.delete('synced_quizzes/grp-1');
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({ graded: 0, correct: 0 });
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'Duluth', count: 1, isCorrect: false },
      { label: 'St. Paul', count: 1, isCorrect: false },
    ]);
  });

  it('grades a keyless group from the teacher-written assignment key', async () => {
    const stub = seedPipeline({
      'users/tA/quiz_assignments/sess-a/key/answers': {
        questions: [
          {
            id: 'q1',
            type: 'MC',
            correctAnswer: 'St. Paul',
            incorrectAnswers: ['Duluth'],
          },
        ],
      },
    });
    stub.store.delete('synced_quizzes/grp-1');
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0].text).toBe('Capital?');
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'Duluth', count: 1, isCorrect: false },
      { label: 'St. Paul', count: 1, isCorrect: true },
    ]);
  });

  it('ignores a group at the id that only carries the PLC id, not a contributing teacher', async () => {
    const stub = seedPipeline({
      'synced_quizzes/grp-1': {
        title: 'Planted',
        plcId: 'plc-1',
        participants: { intruder: { joinedAt: 1 } },
        questions: [
          {
            id: 'q1',
            type: 'MC',
            text: 'Capital?',
            correctAnswer: 'Duluth',
            incorrectAnswers: ['St. Paul'],
          },
        ],
      },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(
      (
        perQuestion[0].choiceDistribution as {
          label: string;
          isCorrect: boolean;
        }[]
      )
        .filter((c) => c.isCorrect)
        .map((c) => c.label)
    ).not.toContain('Duluth');
  });

  it('counts a wrong answer tagged isCorrect: true as incorrect', async () => {
    const stub = seedPipeline({
      'quiz_sessions/sess-a/responses/r1': {
        studentUid: 'stu-1',
        status: 'completed',
        score: null,
        servedQuestionIds: ['q1'],
        answers: [
          {
            questionId: 'q1',
            answer: 'Duluth',
            answeredAt: 1,
            isCorrect: true,
          },
        ],
      },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({ graded: 2, correct: 0 });
  });

  it('skips sessions owned by a removed member or a non-member', async () => {
    const stub = seedPipeline();
    stub.store.set('plcs/plc-1', {
      ...stub.get('plcs/plc-1'),
      members: {
        tA: { displayName: 'Ada', role: 'lead', status: 'active' },
        tB: { displayName: 'Bea', role: 'member', status: 'removed' },
      },
    });
    stub.store.set('quiz_sessions/sess-x', {
      teacherUid: 'outsider',
      plcId: 'plc-1',
      syncGroupId: 'grp-1',
      publicQuestions,
    });
    stub.store.set('quiz_sessions/sess-x/responses/r1', {
      studentUid: 'stu-x',
      status: 'completed',
      score: 100,
      answers: [{ questionId: 'q1', answer: 'St. Paul' }],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.get('plcs/plc-1/aggregates/grp-1')).toMatchObject({
      linkedSessionCount: 1,
      studentCount: 1,
      contributorUids: ['tA'],
    });
  });

  it('treats a synced group from another PLC as keyless', async () => {
    const stub = seedPipeline();
    stub.store.set('synced_quizzes/grp-1', {
      ...stub.get('synced_quizzes/grp-1'),
      plcId: 'plc-victim',
      participants: { victim: { joinedAt: 1 } },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({ graded: 0 });
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'Duluth', count: 1, isCorrect: false },
      { label: 'St. Paul', count: 1, isCorrect: false },
    ]);
  });

  it('uses a synced group that lists a contributing teacher as a participant', async () => {
    const stub = seedPipeline();
    stub.store.set('synced_quizzes/grp-1', {
      ...stub.get('synced_quizzes/grp-1'),
      plcId: '',
      participants: { tB: { joinedAt: 1 } },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-1')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'St. Paul', count: 1, isCorrect: true },
      { label: 'Duluth', count: 1, isCorrect: false },
    ]);
  });

  it('leaves dirtyAt alone when a trigger re-dirtied it mid-run', async () => {
    const stub = seedPipeline();
    stub.hooks.beforeQuery = async (label) => {
      if (label !== 'quiz_sessions') return;
      stub.hooks.beforeQuery = undefined;
      await stub.db
        .doc('plcs/plc-1/assessments/grp-1')
        .update({ dirtyAt: NOW + 5 });
    };
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW + 5);
    expect(stub.has('plcs/plc-1/aggregates/grp-1')).toBe(true);
  });

  it('claims the mark before reading sources, so a change during the run is not cleared', async () => {
    const stub = seedPipeline();
    let seenDuringRun: unknown;
    stub.hooks.beforeQuery = (label) => {
      if (label !== 'quiz_sessions') return;
      stub.hooks.beforeQuery = undefined;
      seenDuringRun = stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt;
    };
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(seenDuringRun).toBe(-(NOW - 1000));
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();
  });

  it('deletes the aggregate and clears dirtyAt for a tombstoned assessment', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/grp-1': {
        id: 'grp-1',
        syncGroupId: 'grp-1',
        deletedAt: NOW - 10,
        dirtyAt: NOW - 5,
      },
      'plcs/plc-1/aggregates/grp-1': { assessmentId: 'grp-1', stale: true },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.has('plcs/plc-1/aggregates/grp-1')).toBe(false);
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();
  });

  it('drops an orphan aggregate when the assessment doc is gone', async () => {
    const stub = makeStubFirestore({
      'plcs/plc-1/aggregates/gone': { assessmentId: 'gone' },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'gone');
    expect(stub.has('plcs/plc-1/aggregates/gone')).toBe(false);
  });

  it('writes a zeroed aggregate when no sessions are linked yet', async () => {
    const stub = seedPipeline();
    for (const key of Array.from(stub.store.keys())) {
      if (key.startsWith('quiz_sessions/')) stub.store.delete(key);
    }
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-1');
    expect(stub.get('plcs/plc-1/aggregates/grp-1')).toMatchObject({
      studentCount: 0,
      teacherCount: 0,
      sessionCount: 0,
      linkedSessionCount: 0,
      publishedSessionCount: 0,
      scoredStudentCount: 0,
      perTeacher: [],
    });
  });
});

describe('recomputeOnePlcAssessment for a video activity', () => {
  const vaQuestions = [
    {
      id: 'v1',
      type: 'MC',
      text: 'Capital?',
      correctAnswer: 'St. Paul',
      incorrectAnswers: ['Duluth'],
      timestamp: 5,
    },
    {
      id: 'v2',
      type: 'FIB',
      text: 'Color?',
      correctAnswer: 'gray',
      acceptableVariants: ['grey'],
      timestamp: 9,
    },
    { id: 'v3', type: 'SA', text: 'Why?', correctAnswer: '', points: 2 },
  ];
  const vaPublic = [
    {
      id: 'v1',
      type: 'MC',
      text: 'Capital?',
      options: ['Duluth', 'St. Paul'],
      timestamp: 5,
    },
    { id: 'v2', type: 'FIB', text: 'Color?', timestamp: 9 },
    { id: 'v3', type: 'SA', text: 'Why?', timestamp: 12 },
  ];

  function seedVideo() {
    return makeStubFirestore({
      'plcs/plc-1': {
        memberUids: ['tA'],
        members: { tA: { displayName: 'Ada', status: 'active' } },
      },
      'plcs/plc-1/assessments/grp-v': {
        id: 'grp-v',
        title: 'Cell video',
        kind: 'video-activity',
        syncGroupId: 'grp-v',
        status: 'active',
        dirtyAt: NOW - 1000,
      },
      'synced_video_activities/grp-v': {
        plcId: 'plc-1',
        participants: { tA: { joinedAt: 1 } },
        questions: vaQuestions,
      },
      'video_activity_sessions/va-a': {
        teacherUid: 'tA',
        activityId: 'act-a',
        activityTitle: 'Cell video',
        status: 'ended',
        plcId: 'plc-1',
        syncGroupId: 'grp-v',
        scorePublishedAt: NOW - 5,
        publicQuestions: vaPublic,
      },
      'video_activity_sessions/va-a/responses/r1': {
        studentUid: 'stu-1',
        completedAt: NOW - 100,
        score: 80,
        answers: [
          { questionId: 'v1', answer: 'St. Paul', answeredAt: 1 },
          { questionId: 'v2', answer: 'Grey', answeredAt: 2 },
          { questionId: 'v3', answer: 'Because', answeredAt: 3 },
        ],
        grading: { v3: { pointsAwarded: 2 } },
      },
      'video_activity_sessions/va-a/responses/r2': {
        studentUid: 'stu-2',
        completedAt: null,
        score: null,
        answers: [{ questionId: 'v1', answer: 'Duluth', answeredAt: 1 }],
      },
      'quiz_sessions/qs-other': {
        teacherUid: 'tA',
        status: 'ended',
        plcId: 'plc-1',
        syncGroupId: 'grp-v',
        publicQuestions: [],
      },
      'quiz_sessions/qs-other/responses/r1': {
        studentUid: 'stu-9',
        status: 'completed',
        score: 100,
        answers: [],
      },
    });
  }

  it('pools completed video responses, maps short answer to free-response and uses variants', async () => {
    const stub = seedVideo();
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');

    const agg = stub.get('plcs/plc-1/aggregates/grp-v');
    expect(agg).toMatchObject({
      kind: 'video-activity',
      studentCount: 1,
      sessionCount: 1,
      linkedSessionCount: 1,
      publishedSessionCount: 1,
      computedFromSessionIds: ['va-a'],
      alignment: 'byId',
    });
    const perQuestion = agg!.perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({ questionId: 'v1', correct: 1 });
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'St. Paul', count: 1, isCorrect: true },
      { label: 'Duluth', count: 0, isCorrect: false },
    ]);
    expect(perQuestion[1]).toMatchObject({ questionId: 'v2', correct: 1 });
    expect(perQuestion[2]).toMatchObject({
      questionId: 'v3',
      scoring: 'points',
      pointsEarned: 2,
      pointsPossible: 2,
    });
    expect(stub.get('plcs/plc-1/assessments/grp-v')?.dirtyAt).toBeNull();
  });

  it('keeps a short answer awaiting its mark when the teacher has not graded it', async () => {
    const stub = seedVideo();
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: NOW - 100,
      score: null,
      answers: [{ questionId: 'v3', answer: 'Because', answeredAt: 3 }],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-v')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[2]).toMatchObject({
      questionId: 'v3',
      answered: 1,
      graded: 0,
      pointsEarned: 0,
    });
  });

  it('grades video fill-in-the-blank without accents and quiz fill-in-the-blank with them', async () => {
    const stub = seedVideo();
    stub.store.set('synced_video_activities/grp-v', {
      plcId: 'plc-1',
      participants: { tA: { joinedAt: 1 } },
      questions: [
        { id: 'v2', type: 'FIB', text: 'Verb?', correctAnswer: 'está' },
      ],
    });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [{ questionId: 'v2', answer: 'esta', answeredAt: 1 }],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const row = (
      stub.get('plcs/plc-1/aggregates/grp-v')!.perQuestion as Array<
        Record<string, unknown>
      >
    ).find((q) => q.questionId === 'v2');
    expect(row).toMatchObject({ correct: 1 });
  });

  it('scores video choose-all partial credit as right picks minus wrong picks', async () => {
    const stub = seedVideo();
    stub.store.set('synced_video_activities/grp-v', {
      plcId: 'plc-1',
      participants: { tA: { joinedAt: 1 } },
      questions: [
        {
          id: 'v4',
          type: 'MA',
          text: 'Pick',
          correctAnswer: 'a|b',
          incorrectAnswers: ['c', 'd'],
          allowPartialCredit: true,
          points: 4,
        },
      ],
    });
    stub.store.set('video_activity_sessions/va-a', {
      ...stub.get('video_activity_sessions/va-a')!,
      publicQuestions: [
        { id: 'v4', type: 'MA', text: 'Pick', options: ['a', 'b', 'c', 'd'] },
      ],
    });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [{ questionId: 'v4', answer: 'a|c|d', answeredAt: 1 }],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const row = (
      stub.get('plcs/plc-1/aggregates/grp-v')!.perQuestion as Array<
        Record<string, unknown>
      >
    ).find((q) => q.questionId === 'v4');
    expect(row).toMatchObject({ pointsEarned: 0, pointsPossible: 4 });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [{ questionId: 'v4', answer: 'a|b|c', answeredAt: 1 }],
    });
    stub.store.set('plcs/plc-1/assessments/grp-v', {
      syncGroupId: 'grp-v',
      kind: 'video-activity',
      dirtyAt: 5,
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const again = (
      stub.get('plcs/plc-1/aggregates/grp-v')!.perQuestion as Array<
        Record<string, unknown>
      >
    ).find((q) => q.questionId === 'v4');
    expect(again).toMatchObject({ pointsEarned: 2 });
  });

  it('scores a live run only on asked questions and server-checked answers', async () => {
    const stub = seedVideo();
    stub.store.set('video_activity_sessions/va-a', {
      ...stub.get('video_activity_sessions/va-a')!,
      sessionMode: 'teacher',
      live: { askedQuestionIds: ['v1'] },
    });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [
        { questionId: 'v1', answer: 'St. Paul', answeredAt: 1 },
        { questionId: 'v2', answer: 'gray', answeredAt: 2 },
      ],
      checkedAnswers: { v1: { answer: 'Duluth' }, v2: { answer: 'gray' } },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-v')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion.find((q) => q.questionId === 'v1')).toMatchObject({
      correct: 0,
    });
    expect(perQuestion.find((q) => q.questionId === 'v2')).toMatchObject({
      servedCount: 0,
      correct: 0,
    });
  });

  it('grades a typeless video question as multiple choice', async () => {
    const stub = seedVideo();
    stub.store.set('synced_video_activities/grp-v', {
      plcId: 'plc-1',
      participants: { tA: { joinedAt: 1 } },
      questions: [{ id: 'v1', text: 'Capital?', correctAnswer: 'St. Paul' }],
    });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [{ questionId: 'v1', answer: 'St. Paul', answeredAt: 1 }],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const row = (
      stub.get('plcs/plc-1/aggregates/grp-v')!.perQuestion as Array<
        Record<string, unknown>
      >
    ).find((q) => q.questionId === 'v1');
    expect(row).toMatchObject({ correct: 1 });
  });

  it('leaves a live response with no asked questions out of the averages', async () => {
    const stub = seedVideo();
    stub.store.set('video_activity_sessions/va-a', {
      ...stub.get('video_activity_sessions/va-a')!,
      sessionMode: 'teacher',
      live: { askedQuestionIds: [] },
    });
    stub.store.set('video_activity_sessions/va-a/responses/r1', {
      studentUid: 'stu-1',
      completedAt: 1,
      score: null,
      answers: [],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    expect(stub.get('plcs/plc-1/aggregates/grp-v')).toMatchObject({
      studentCount: 1,
      scoredStudentCount: 0,
    });
  });

  it('cuts a live response to the first answer the server checked', () => {
    const data = liveVideoResponseData({
      answers: [
        { questionId: 'a', answer: 'x' },
        { questionId: 'a', answer: 'y' },
        { questionId: 'b', answer: 'z' },
      ],
      checkedAnswers: { a: { answer: 'x' } },
    });
    expect(data.answers).toEqual([{ questionId: 'a', answer: 'x' }]);
    const plain = { answers: [{ questionId: 'a', answer: 'x' }] };
    expect(liveVideoResponseData(plain)).toBe(plain);
  });

  it('grades from the session key when the synced group has none', async () => {
    const stub = seedVideo();
    stub.store.delete('synced_video_activities/grp-v');
    stub.store.set('video_activity_sessions/va-a/key/answers', {
      questions: vaQuestions,
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'grp-v');
    const perQuestion = stub.get('plcs/plc-1/aggregates/grp-v')!
      .perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion[0]).toMatchObject({ questionId: 'v1', correct: 1 });
    expect(perQuestion[0].choiceDistribution).toEqual([
      { label: 'Duluth', count: 0, isCorrect: false },
      { label: 'St. Paul', count: 1, isCorrect: true },
    ]);
  });
});

describe('runRecomputePlcAssessments', () => {
  it('processes dirty assessments oldest-first across PLCs and skips clean ones', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/clean': {
        id: 'clean',
        syncGroupId: 'grp-clean',
        dirtyAt: null,
      },
      'plcs/plc-2/assessments/older': {
        id: 'older',
        title: 'Older',
        syncGroupId: 'grp-older',
        dirtyAt: NOW - 50_000,
      },
    });
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(counts).toEqual({ scanned: 2, recomputed: 2, failed: 0 });
    expect(stub.has('plcs/plc-1/aggregates/grp-1')).toBe(true);
    expect(stub.has('plcs/plc-2/aggregates/older')).toBe(true);
    expect(stub.has('plcs/plc-1/aggregates/clean')).toBe(false);
    const order = stub.writes
      .filter((w) => w.op === 'set' && w.path.includes('/aggregates/'))
      .map((w) => w.path);
    expect(order).toEqual([
      'plcs/plc-2/aggregates/older',
      'plcs/plc-1/aggregates/grp-1',
    ]);
  });

  it('skips and unmarks a stray assessments doc outside plcs/{id}/assessments', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/x/assessments/stray': {
        id: 'stray',
        syncGroupId: 'x/assessments/stray',
        dirtyAt: 1,
      },
    });
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(
      stub.get('plcs/plc-1/assessments/x/assessments/stray')?.dirtyAt
    ).toBe(null);
    expect(stub.has('plcs/plc-1/aggregates/stray')).toBe(false);
    expect(stub.has('plcs/x/aggregates/stray')).toBe(false);
  });

  it('refreshes stale-schema aggregates with spare budget', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/grp-1': {
        id: 'grp-1',
        title: 'Unit 4 CFA',
        kind: 'quiz',
        syncGroupId: 'grp-1',
        status: 'active',
        dirtyAt: null,
      },
      'plcs/plc-1/aggregates/grp-1': {
        assessmentId: 'grp-1',
        schemaVersion: 3,
      },
      'plcs/plc-1/aggregates/_migration': { done: true },
    });
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(counts).toEqual({ scanned: 1, recomputed: 1, failed: 0 });
    expect(stub.get('plcs/plc-1/aggregates/grp-1')?.schemaVersion).toBe(
      AGGREGATE_SCHEMA_VERSION
    );
    expect(stub.has('plcs/plc-1/aggregates/_migration')).toBe(true);
  });

  it('honors the batch limit', async () => {
    const stub = seedPipeline({
      'plcs/plc-2/assessments/older': {
        id: 'older',
        syncGroupId: 'grp-older',
        dirtyAt: NOW - 50_000,
      },
    });
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db, {
      limit: 1,
    });
    expect(counts.scanned).toBe(1);
    expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBe(NOW - 1000);
  });

  it('counts a failed item and keeps going', async () => {
    const stub = seedPipeline({
      'plcs/plc-2/assessments/older': {
        id: 'older',
        syncGroupId: 'grp-older',
        dirtyAt: NOW - 50_000,
      },
    });
    stub.hooks.beforeWrite = (op, path) => {
      if (op === 'set' && path === 'plcs/plc-2/aggregates/older') {
        throw new Error('boom');
      }
    };
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(counts).toEqual({ scanned: 2, recomputed: 1, failed: 1 });
    expect(stub.has('plcs/plc-1/aggregates/grp-1')).toBe(true);
    const requeued = stub.get('plcs/plc-2/assessments/older')?.dirtyAt;
    expect(typeof requeued).toBe('number');
    expect(requeued as number).toBeGreaterThan(NOW - 1000);
  });

  it('leaves a newer trigger mark alone when a recompute fails', async () => {
    const stub = seedPipeline({
      'plcs/plc-2/assessments/older': {
        id: 'older',
        syncGroupId: 'grp-older',
        dirtyAt: NOW - 50_000,
      },
    });
    stub.hooks.beforeWrite = (op, path) => {
      if (op === 'set' && path === 'plcs/plc-2/aggregates/older') {
        stub.store.set('plcs/plc-2/assessments/older', {
          ...stub.get('plcs/plc-2/assessments/older'),
          dirtyAt: NOW + 7,
        });
        throw new Error('boom');
      }
    };
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBe(NOW + 7);
  });
});

describe('runRecomputePlcAssessments failure cap', () => {
  const FAIL = 'plc_recompute_failures/plc-2/recompute_failures/older';
  const failing = (count?: number) => {
    const stub = seedPipeline({
      'plcs/plc-2/assessments/older': {
        id: 'older',
        syncGroupId: 'grp-older',
        dirtyAt: NOW - 50_000,
      },
      ...(count === undefined ? {} : { [FAIL]: { count } }),
    });
    stub.hooks.beforeWrite = (op, path) => {
      if (op === 'set' && path === 'plcs/plc-2/aggregates/older')
        throw new Error('boom');
    };
    return stub;
  };

  it('counts each failure and keeps retrying below the cap', async () => {
    const stub = failing();
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.get(FAIL)?.count).toBe(1);
    expect(typeof stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBe(
      'number'
    );
  });

  it('stops retrying once the cap is reached', async () => {
    const stub = failing(RECOMPUTE_MAX_FAILURES - 1);
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(counts.failed).toBe(1);
    expect(stub.get(FAIL)?.count).toBe(RECOMPUTE_MAX_FAILURES);
    expect(stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBeNull();
    const again = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(again.failed).toBe(0);
  });

  it('gives a parked assessment fresh retries once a new trigger marks it dirty', async () => {
    const stub = failing(RECOMPUTE_MAX_FAILURES);
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.get(FAIL)?.count).toBe(1);
    expect(typeof stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBe(
      'number'
    );
  });

  it('parks an assessment whose earlier runs never finished', async () => {
    const stub = failing();
    stub.store.set(FAIL, { attempts: RECOMPUTE_MAX_UNFINISHED });
    stub.store.set('plcs/plc-2/assessments/older', {
      id: 'older',
      syncGroupId: 'grp-older',
      dirtyAt: -(NOW - 50_000),
    });
    stub.hooks.beforeWrite = undefined;
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBeNull();
    expect(stub.has('plcs/plc-2/aggregates/older')).toBe(false);
  });

  it('recomputes instead of parking when a new trigger re-marked it after the unfinished runs', async () => {
    const stub = failing();
    const claimed = NOW - 50_000;
    stub.store.set(FAIL, {
      attempts: RECOMPUTE_MAX_UNFINISHED,
      lastMark: claimed,
    });
    stub.store.set('plcs/plc-2/assessments/older', {
      id: 'older',
      syncGroupId: 'grp-older',
      dirtyAt: NOW - 10_000,
    });
    stub.hooks.beforeWrite = undefined;
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.has('plcs/plc-2/aggregates/older')).toBe(true);
  });

  it('still parks when the mark is the one the unfinished runs already saw', async () => {
    const stub = failing();
    const mark = NOW - 50_000;
    stub.store.set(FAIL, {
      attempts: RECOMPUTE_MAX_UNFINISHED,
      lastMark: mark,
    });
    stub.hooks.beforeWrite = undefined;
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.get('plcs/plc-2/assessments/older')?.dirtyAt).toBeNull();
    expect(stub.has('plcs/plc-2/aggregates/older')).toBe(false);
  });

  it('clears the failure count after a successful recompute', async () => {
    const stub = failing(3);
    stub.hooks.beforeWrite = undefined;
    await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(stub.has(FAIL)).toBe(false);
    expect(stub.has('plcs/plc-2/aggregates/older')).toBe(true);
  });

  it('skips a stale aggregate that has hit the cap', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/grp-1': {
        id: 'grp-1',
        kind: 'quiz',
        syncGroupId: 'grp-1',
        status: 'active',
        dirtyAt: null,
      },
      'plcs/plc-1/aggregates/grp-1': {
        assessmentId: 'grp-1',
        schemaVersion: 3,
      },
      'plc_recompute_failures/plc-1/recompute_failures/grp-1': {
        count: RECOMPUTE_MAX_FAILURES,
      },
    });
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
    expect(counts.scanned).toBe(0);
    expect(stub.get('plcs/plc-1/aggregates/grp-1')?.schemaVersion).toBe(3);
  });

  it('pages past capped stale aggregates to reach the rest', async () => {
    const stub = seedPipeline({
      'plcs/plc-1/assessments/grp-1': {
        id: 'grp-1',
        kind: 'quiz',
        syncGroupId: 'grp-1',
        status: 'active',
        dirtyAt: null,
      },
      'plcs/plc-0/aggregates/a': { assessmentId: 'a', schemaVersion: 3 },
      'plcs/plc-0/aggregates/b': { assessmentId: 'b', schemaVersion: 3 },
      'plcs/plc-1/aggregates/grp-1': {
        assessmentId: 'grp-1',
        schemaVersion: 3,
      },
      'plc_recompute_failures/plc-0/recompute_failures/a': {
        count: RECOMPUTE_MAX_FAILURES,
      },
      'plc_recompute_failures/plc-0/recompute_failures/b': {
        count: RECOMPUTE_MAX_FAILURES,
      },
    });
    const counts = await runRecomputePlcAssessments(stub.db as unknown as Db, {
      limit: 1,
    });
    expect(counts.scanned).toBe(1);
    expect(stub.get('plcs/plc-1/aggregates/grp-1')?.schemaVersion).toBe(
      AGGREGATE_SCHEMA_VERSION
    );
  });
});

describe('recomputeOnePlcAssessment assignmentId check', () => {
  it('treats a malformed assignmentId as no assignment instead of failing', async () => {
    for (const assignmentId of ['x/y', 'x//y', '__x__']) {
      const stub = seedPipeline();
      stub.store.set('quiz_sessions/sess-a', {
        ...stub.get('quiz_sessions/sess-a'),
        assignmentId,
      });
      const realCollection = stub.db.collection.bind(stub.db);
      const strictDoc =
        <T>(doc: (id: string) => T) =>
        (id: string) => {
          if (!id || id.includes('/') || /^__.*__$/.test(id))
            throw new Error(`Invalid document id ${id}`);
          return doc(id);
        };
      (stub.db as { collection: (path: string) => unknown }).collection = (
        path
      ) => {
        const col = realCollection(path);
        return {
          ...col,
          doc: (uid: string) => {
            const user = col.doc(uid);
            return {
              ...user,
              collection: (name: string) => {
                const sub = user.collection(name);
                return { ...sub, doc: strictDoc(sub.doc) };
              },
            };
          },
        };
      };
      const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
      expect(counts.failed).toBe(0);
      expect(stub.has('plcs/plc-1/aggregates/grp-1')).toBe(true);
      expect(stub.get('plcs/plc-1/assessments/grp-1')?.dirtyAt).toBeNull();
    }
  });
});

describe('isDocumentId', () => {
  it('accepts one document id and refuses paths and reserved ids', () => {
    expect(isDocumentId('set-1')).toBe(true);
    for (const bad of ['', 'x/y', 'x//y', '__x__', '.', '..', 'a'.repeat(1501)])
      expect(isDocumentId(bad)).toBe(false);
  });
});

describe('assignment-doc FIB translation inputs', () => {
  it('keeps only non-empty string answers per locale', () => {
    expect(
      parseLocalizedFibAnswers({
        q1: { es: ['cuatro', '', 7], fr: [], de: 'nope' },
        q2: 'nope',
        q3: { es: ['  '] },
      })
    ).toEqual({ q1: { es: ['cuatro'] } });
    expect(parseLocalizedFibAnswers(null)).toBeUndefined();
    expect(parseLocalizedFibAnswers({ q1: { es: [] } })).toBeUndefined();
  });

  it('reduces student overrides to the served language', () => {
    expect(
      parseServedLanguages({
        'stu-1': { language: 'es', timeMultiplier: 1.5 },
        'stu-2': { timeMultiplier: 2 },
        'stu-3': null,
      })
    ).toEqual({ 'stu-1': { language: 'es' } });
    expect(parseServedLanguages(undefined)).toBeUndefined();
  });

  it('keeps the class-default served language per student', () => {
    expect(
      parseServedLanguageMap({ 'stu-1': 'es', 'stu-2': '', 'stu-3': 4 })
    ).toEqual({ 'stu-1': 'es' });
    expect(parseServedLanguageMap(undefined)).toBeUndefined();
  });
});

describe('recomputeOnePlcAssessment for Flashcards checks', () => {
  afterEach(() => __setSessionRowDeps(null));
  const cards = [
    { id: 'c1', term: 'perro', definition: 'dog' },
    { id: 'c2', term: 'gato', definition: 'cat' },
  ];
  const seedFlashcards = () =>
    makeStubFirestore({
      'plcs/plc-1': {
        memberUids: ['tA', 'tB', 'tGone'],
        members: {
          tA: { displayName: 'Ada', status: 'active' },
          tB: { displayName: 'Bea', status: 'active' },
          tGone: { displayName: 'Gus', status: 'removed' },
        },
      },
      'plcs/plc-1/assessments/set-1': {
        id: 'set-1',
        title: 'Unit 4 vocab',
        kind: 'flashcard-check',
        syncGroupId: 'set-1',
        status: 'active',
        dirtyAt: NOW - 1000,
      },
      'flashcard_sessions/fa': {
        kind: 'check',
        checkMode: 'write',
        teacherUid: 'tA',
        plcId: 'plc-1',
        syncGroupId: 'set-1',
        cards,
        classIds: ['class-a'],
      },
      'flashcard_sessions/fa/progress/stu-1': {
        classId: 'class-a',
        submittedAt: NOW,
        score: 2,
        total: 2,
        answerLog: [
          { cardId: 'c1', response: 'dog', correct: true },
          { cardId: 'c2', response: 'cat', correct: true },
        ],
      },
      'flashcard_sessions/fa/progress/stu-2': {
        classId: 'class-a',
        submittedAt: NOW,
        score: 0,
        total: 2,
        answerLog: [
          { cardId: 'c1', response: 'cat', correct: false },
          { cardId: 'c2', response: 'dog', correct: false },
        ],
      },
      'flashcard_sessions/fa/progress/stu-studying': {
        classId: 'class-a',
        round: 2,
      },
      'flashcard_sessions/fb': {
        kind: 'check',
        checkMode: 'flashcards',
        teacherUid: 'tB',
        plcId: 'plc-1',
        syncGroupId: 'set-1',
        cardsInContent: true,
        cards: [],
      },
      'flashcard_sessions/fb/content/cards': { cards },
      'flashcard_sessions/fb/progress/stu-3': {
        classId: 'class-b',
        submittedAt: NOW,
        score: 2,
        total: 2,
        answerLog: [],
      },
      'flashcard_sessions/fgone': {
        kind: 'check',
        checkMode: 'write',
        teacherUid: 'tGone',
        plcId: 'plc-1',
        syncGroupId: 'set-1',
        cards,
      },
      'flashcard_sessions/fgone/progress/stu-9': {
        submittedAt: NOW,
        score: 2,
        total: 2,
        answerLog: [],
      },
      'flashcard_sessions/fstaff': {
        kind: 'check',
        checkMode: 'write',
        audience: 'staff',
        teacherUid: 'tA',
        plcId: 'plc-1',
        syncGroupId: 'set-1',
        cards,
      },
      'flashcard_sessions/fstaff/progress/staff-1': {
        submittedAt: NOW,
        score: 2,
        total: 2,
        answerLog: [],
      },
    });

  it('pools submitted checks, with mastery checks counted as finished only', async () => {
    const stub = seedFlashcards();
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'set-1');
    const agg = stub.get('plcs/plc-1/aggregates/set-1');
    expect(agg).toMatchObject({
      kind: 'flashcard-check',
      title: 'Unit 4 vocab',
      teacherCount: 2,
      studentCount: 3,
      scoredStudentCount: 2,
      teamAveragePercent: 50,
      sessionCount: 2,
      linkedSessionCount: 2,
      contributorUids: ['tA', 'tB'],
      ranAt: 'SERVER_TS',
    });
    const perQuestion = agg!.perQuestion as Array<Record<string, unknown>>;
    expect(perQuestion.map((q) => [q.text, q.answered, q.correct])).toEqual([
      ['perro', 2, 1],
      ['gato', 2, 1],
    ]);
    expect(perQuestion[0].choiceDistribution).toEqual([]);
    const json = JSON.stringify(agg);
    expect(json).not.toContain('stu-');
    expect(json).not.toContain('dog');
    expect(stub.get('plcs/plc-1/assessments/set-1')?.dirtyAt).toBeNull();
  });

  it('treats a malformed setId as no set instead of failing the recompute', async () => {
    for (const setId of ['x/y', 'x//y', '__x__']) {
      const stub = seedFlashcards();
      stub.store.set('flashcard_sessions/fa', {
        ...stub.get('flashcard_sessions/fa'),
        setId,
      });
      const realDoc = stub.db.doc.bind(stub.db);
      (stub.db as { doc: (path: string) => unknown }).doc = (path) => {
        const parts = path.split('/');
        if (parts.length % 2 || parts.some((p) => !p || /^__.*__$/.test(p)))
          throw new Error(`Invalid document path ${path}`);
        return realDoc(path);
      };
      const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
      expect(counts.failed).toBe(0);
      expect(stub.has('plcs/plc-1/aggregates/set-1')).toBe(true);
      expect(stub.get('plcs/plc-1/assessments/set-1')?.dirtyAt).toBeNull();
    }
  });

  it('rolls each teacher’s set tags into targets and standards', async () => {
    const stub = seedFlashcards();
    stub.store.set('flashcard_sessions/fa', {
      ...stub.get('flashcard_sessions/fa'),
      setId: 'set-1',
    });
    stub.store.set('users/tA/flashcard_sets/set-1', {
      targets: [
        {
          id: 'mn:WL.1',
          kind: 'standard',
          code: 'WL.1',
          label: 'Interpret words',
        },
        {
          id: 'lt-1',
          kind: 'plc',
          ownerId: 'plc-1',
          label: 'Name animals',
          standardIds: ['mn:WL.2'],
        },
        { id: 'p-1', kind: 'personal', label: 'My private goal' },
      ],
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'set-1');
    const agg = stub.get('plcs/plc-1/aggregates/set-1')!;
    const rows = (key: string) =>
      (agg[key] as Array<Record<string, unknown>>).map((r) => [
        r.targetId,
        r.attempted,
        r.correctPercent,
      ]);
    expect(rows('perTarget')).toEqual([
      ['lt-1', 4, 50],
      ['mn:WL.1', 4, 50],
    ]);
    expect(rows('perStandard')).toEqual([
      ['mn:WL.1', 4, 50],
      ['mn:WL.2', 4, 50],
    ]);
    expect(JSON.stringify(agg)).not.toContain('My private goal');
  });

  it('leaves out a class the teacher removed', async () => {
    const stub = seedFlashcards();
    __setSessionRowDeps({
      enrollment: () => Promise.resolve({ uids: new Set(), degraded: null }),
      hmacSecret: () => 'secret',
    });
    stub.store.set('flashcard_sessions/fa', {
      ...stub.get('flashcard_sessions/fa'),
      classIds: ['class-c'],
      removedClasses: { classIds: ['class-a'] },
    });
    await recomputeOnePlcAssessment(stub.db as unknown as Db, 'plc-1', 'set-1');
    expect(stub.get('plcs/plc-1/aggregates/set-1')).toMatchObject({
      studentCount: 1,
      scoredStudentCount: 0,
    });
  });

  describe('with a student in two of the classes', () => {
    const seedRemoved = () => {
      const stub = seedFlashcards();
      stub.store.set('flashcard_sessions/fa', {
        ...stub.get('flashcard_sessions/fa'),
        classIds: ['class-c'],
        removedClasses: { classIds: ['class-a'] },
      });
      return stub;
    };
    const enrol = (
      enrollment: (
        ownerUid: string,
        classId: string
      ) => Promise<{
        uids: Set<string>;
        degraded: RosterUnavailableError | null;
      }>
    ) => {
      const spy = vi.fn(enrollment);
      __setSessionRowDeps({ enrollment: spy, hmacSecret: () => 'secret' });
      return spy;
    };
    const listed = (...uids: string[]) =>
      Promise.resolve({ uids: new Set(uids), degraded: null });
    const outage = () =>
      Promise.resolve({
        uids: new Set<string>(),
        degraded: new RosterUnavailableError(new Error('ClassLink is down')),
      });
    const earlier = {
      studentCount: 3,
      schemaVersion: AGGREGATE_SCHEMA_VERSION,
    };

    it('keeps their Check and still leaves out a student only in the removed class', async () => {
      const stub = seedRemoved();
      const spy = enrol(() => listed('stu-1'));
      await recomputeOnePlcAssessment(
        stub.db as unknown as Db,
        'plc-1',
        'set-1'
      );
      const agg = stub.get('plcs/plc-1/aggregates/set-1')!;
      expect(agg).toMatchObject({
        studentCount: 2,
        scoredStudentCount: 1,
        teamAveragePercent: 100,
      });
      expect(
        (agg.perTeacher as Array<Record<string, unknown>>)[0]
      ).toMatchObject({ teacherUid: 'tA', classCount: 1, studentCount: 1 });
      expect(spy.mock.calls).toEqual([['tA', 'class-c']]);
    });

    it.each([
      ['comes back degraded', outage],
      ['rejects', () => Promise.reject(new Error('ClassLink is down'))],
    ])('keeps the earlier result when the class list %s', async (_, lookup) => {
      const stub = seedRemoved();
      stub.store.set('plcs/plc-1/aggregates/set-1', earlier);
      enrol(lookup);
      const counts = await runRecomputePlcAssessments(stub.db as unknown as Db);
      expect(counts).toMatchObject({ recomputed: 0, failed: 1 });
      expect(stub.get('plcs/plc-1/aggregates/set-1')).toEqual(earlier);
      expect(stub.get('plcs/plc-1/assessments/set-1')?.dirtyAt).toBeGreaterThan(
        0
      );
    });

    it('publishes without them once the retries run out', async () => {
      const stub = seedRemoved();
      stub.store.set('plcs/plc-1/aggregates/set-1', earlier);
      enrol(outage);
      const db = stub.db as unknown as Db;
      for (let run = 1; run < RECOMPUTE_MAX_FAILURES; run++) {
        await runRecomputePlcAssessments(db);
      }
      expect(stub.get('plcs/plc-1/aggregates/set-1')).toEqual(earlier);
      const last = await runRecomputePlcAssessments(db);
      expect(last).toMatchObject({ recomputed: 1, failed: 0 });
      expect(stub.get('plcs/plc-1/aggregates/set-1')).toMatchObject({
        studentCount: 1,
      });
      expect(stub.get('plcs/plc-1/assessments/set-1')?.dirtyAt).toBeNull();
      expect(
        stub.has('plc_recompute_failures/plc-1/recompute_failures/set-1')
      ).toBe(false);
    });

    it('does not wait on a class list once the student is found', async () => {
      const stub = seedRemoved();
      stub.store.set('flashcard_sessions/fa', {
        ...stub.get('flashcard_sessions/fa'),
        classIds: ['class-c', 'class-d'],
      });
      enrol((_, classId) =>
        classId === 'class-c' ? outage() : listed('stu-1', 'stu-2')
      );
      await recomputeOnePlcAssessment(
        stub.db as unknown as Db,
        'plc-1',
        'set-1'
      );
      expect(stub.get('plcs/plc-1/aggregates/set-1')).toMatchObject({
        studentCount: 3,
      });
    });

    it('reads no class list when no class was removed', async () => {
      const stub = seedFlashcards();
      const spy = enrol(() => listed());
      await recomputeOnePlcAssessment(
        stub.db as unknown as Db,
        'plc-1',
        'set-1'
      );
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
