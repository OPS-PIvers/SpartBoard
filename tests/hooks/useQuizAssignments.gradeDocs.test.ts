import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  runTransaction,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { acceptFibAnswer } from '@/hooks/quizAcceptFibAnswer';
import {
  applySectionCounts,
  sessionNeedsCounts,
  saveCountedChoices,
} from '@/hooks/quizCountedChoicesWrite';
import {
  quizGradeDoc,
  writeQuizGrading,
} from '@/hooks/quizAssignments/gradeDocs';
import { commitResponsePatches } from '@/hooks/quizAssignments/writers';
import type { QuizData, QuizResponse, WrittenAnswerGrade } from '@/types';

const DELETE_FIELD_SENTINEL = Symbol('test:deleteField()');
vi.mock('firebase/firestore', () => ({
  FieldValue: class {},
  arrayUnion: vi.fn((...v: unknown[]) => ({ __arrayUnion: v })),
  collection: vi.fn(),
  deleteField: vi.fn(() => DELETE_FIELD_SENTINEL),
  doc: vi.fn(),
  documentId: vi.fn(() => '__documentId'),
  FieldPath: class {
    segments: string[];
    constructor(...segments: string[]) {
      this.segments = segments;
    }
  },
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  addDoc: vi.fn(),
  query: vi.fn(),
  startAfter: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  runTransaction: vi.fn(),
  updateDoc: vi.fn(),
  writeBatch: vi.fn(),
}));

vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  callJoinSyncedQuizGroup: vi.fn(),
  callLeaveSyncedQuizGroup: vi.fn(),
  createSyncedQuizGroup: vi.fn(),
  pullSyncedQuizContent: vi.fn(),
  publishSyncedQuiz: vi.fn(),
  useSyncedQuizGroupsByIds: vi.fn(() => ({
    groups: new Map(),
    loading: false,
  })),
  SyncedQuizVersionConflictError: class extends Error {},
}));

const rescoreQuizAttempts = vi.hoisted(() => vi.fn());
vi.mock('@/utils/rescoreQuizAttempts', () => ({ rescoreQuizAttempts }));
vi.mock('@/config/firebase', () => ({
  db: {},
  auth: { currentUser: null },
}));

vi.mock('@/hooks/usePlcAssignmentIndex', () => ({
  writePlcAssignmentIndexEntry: vi.fn().mockResolvedValue(undefined),
  mirrorPlcAssignmentStatus: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/hooks/usePlcAssignments', () => ({
  writePlcAssignmentTemplate: vi.fn().mockResolvedValue(undefined),
}));

const TEACHER_UID = 'teacher-1';
const ASSIGNMENT_ID = 'assignment-1';
const SESSION = `quiz_sessions/${ASSIGNMENT_ID}`;
const RESPONSES = `${SESSION}/responses`;
const GRADES = `${SESSION}/grades`;

const quizData = {
  id: 'quiz-1',
  title: 'Test Quiz',
  questions: [
    {
      id: 'q0',
      text: 'Q0',
      type: 'MC' as const,
      correctAnswer: 'a',
      incorrectAnswers: ['b', 'c', 'd'],
      timeLimit: 30,
      points: 1,
    },
    {
      id: 'q1',
      text: 'Q1',
      type: 'MC' as const,
      correctAnswer: 'b',
      incorrectAnswers: ['a'],
      timeLimit: 30,
      points: 1,
    },
  ],
  createdAt: 0,
  updatedAt: 0,
} satisfies QuizData;

const grade: WrittenAnswerGrade = {
  pointsAwarded: 1,
  overallComment: 'Nice',
  gradedBy: 'teacher-1',
  gradedAt: 5,
};

const completed = (over: Partial<QuizResponse> = {}) => ({
  studentUid: 's1',
  status: 'completed',
  completedAttempts: 2,
  answers: [
    { questionId: 'q0', answer: 'a', answeredAt: 1 },
    { questionId: 'q1', answer: 'a', answeredAt: 2 },
  ],
  ...over,
});

const docs: Record<string, Record<string, unknown> | undefined> = {};
const writes: {
  kind: 'update' | 'set' | 'delete';
  ref: string;
  data?: unknown;
  options?: unknown;
}[] = [];

const writer = () => ({
  update: (ref: string, ...args: unknown[]) =>
    writes.push({
      kind: 'update',
      ref,
      data: args.length === 1 ? args[0] : args,
    }),
  set: (ref: string, data: unknown, options?: unknown) =>
    writes.push({ kind: 'set', ref, data, options }),
  delete: (ref: string) => writes.push({ kind: 'delete', ref }),
});

const last = (kind: 'update' | 'set' | 'delete', ref: string) =>
  writes.filter((w) => w.kind === kind && w.ref === ref).at(-1)?.data as
    Record<string, unknown> | undefined;

const join = (...parts: unknown[]) => parts.map(String).join('/');

beforeEach(() => {
  vi.clearAllMocks();
  writes.length = 0;
  for (const k of Object.keys(docs)) delete docs[k];
  (doc as Mock).mockImplementation((base: unknown, ...segs: string[]) =>
    typeof base === 'string' ? join(base, ...segs) : segs.join('/')
  );
  (collection as Mock).mockImplementation((base: unknown, ...segs: string[]) =>
    typeof base === 'string' ? join(base, ...segs) : segs.join('/')
  );
  (onSnapshot as Mock).mockReturnValue(() => undefined);
  (writeBatch as Mock).mockImplementation(() => ({
    ...writer(),
    commit: vi.fn().mockResolvedValue(undefined),
  }));
  (getDoc as Mock).mockImplementation((path: string) =>
    Promise.resolve({
      ref: path,
      id: path.split('/').pop(),
      exists: () => docs[path] != null,
      data: () => docs[path],
    })
  );
  (getDocs as Mock).mockImplementation(() =>
    Promise.resolve({
      docs: Object.keys(docs)
        .filter((p) => p.startsWith(`${RESPONSES}/`))
        .map((p) => ({
          id: p.split('/').pop(),
          ref: p,
          data: () => docs[p],
        })),
    })
  );
  (runTransaction as Mock).mockImplementation(
    (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
      fn({ get: (ref: string) => getDoc(ref as never), ...writer() })
  );
});

describe('quizGradeDoc', () => {
  const graded = {
    score: 50,
    points: { earned: 1, possible: 2, attempt: 2 },
  };
  const verdicts = [
    { questionId: 'q0', answer: 'a', answeredAt: 1, isCorrect: true },
    { questionId: 'q1', answer: 'a', answeredAt: 2, isCorrect: false },
  ];

  it('keeps verdicts and grading off the doc unless responses are shown', () => {
    const data = completed({
      grading: { q1: grade },
      answers: verdicts,
    }) as QuizResponse;
    expect(quizGradeDoc(data, graded, 'score-only', 9)).toEqual({
      score: 50,
      scorePoints: graded.points,
      attempt: 2,
      updatedAt: 9,
    });
    expect(quizGradeDoc(data, graded, undefined, 9)).not.toHaveProperty(
      'isCorrect'
    );
    expect(quizGradeDoc(data, graded, 'score-and-responses', 9)).toEqual({
      score: 50,
      scorePoints: graded.points,
      isCorrect: { q0: true, q1: false },
      grading: { q1: grade },
      attempt: 2,
      updatedAt: 9,
    });
  });

  it('stamps the doc no earlier than the submission it grades', () => {
    const late = completed({ submittedAt: 50 }) as QuizResponse;
    expect(quizGradeDoc(late, graded, 'score-only', 9).updatedAt).toBe(50);
    expect(quizGradeDoc(late, graded, 'score-only', 90).updatedAt).toBe(90);
  });

  it('follows a per-student override', () => {
    const shown = completed({
      answers: verdicts,
      resultsOverride: {
        mode: 'shown',
        visibility: 'score-and-responses',
        publishedAt: 1,
      },
    }) as QuizResponse;
    expect(quizGradeDoc(shown, graded, 'score-only', 9).isCorrect).toEqual({
      q0: true,
      q1: false,
    });
    const hidden = completed({
      answers: verdicts,
      resultsOverride: { mode: 'hidden', publishedAt: 1 },
    }) as QuizResponse;
    expect(
      quizGradeDoc(hidden, graded, 'score-and-responses', 9)
    ).not.toHaveProperty('isCorrect');
  });

  it('takes the score from the response when nothing was regraded', () => {
    const data = completed({
      score: 70,
      scorePoints: { earned: 7, possible: 10, attempt: 2 },
    }) as QuizResponse;
    expect(quizGradeDoc(data, null, 'none', 9)).toEqual({
      score: 70,
      scorePoints: { earned: 7, possible: 10, attempt: 2 },
      attempt: 2,
      updatedAt: 9,
    });
  });
});

describe('useQuizAssignments writes the grade doc beside the response', () => {
  it('class publish writes the same score with attempt and updatedAt', async () => {
    docs[`${RESPONSES}/k1`] = completed();
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-and-responses'
      );
    });
    const response = last('update', `${RESPONSES}/k1`);
    const gradeDoc = last('set', `${GRADES}/k1`);
    expect(response?.score).toBe(50);
    expect(gradeDoc).toEqual({
      score: response?.score,
      scorePoints: response?.scorePoints,
      isCorrect: { q0: true, q1: false },
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('class publish at score-only leaves verdicts off the grade doc', async () => {
    docs[`${RESPONSES}/k1`] = completed();
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishAssignmentScores(
        ASSIGNMENT_ID,
        quizData,
        'score-only'
      );
    });
    expect(last('set', `${GRADES}/k1`)).toEqual({
      score: 50,
      scorePoints: { earned: 1, possible: 2, attempt: 2 },
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('per-student publish writes the grade doc in the same batch', async () => {
    docs[`${RESPONSES}/k1`] = completed();
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.publishResultsForStudents(
        ASSIGNMENT_ID,
        quizData,
        ['k1'],
        'score-and-responses',
        null
      );
    });
    expect(last('update', `${RESPONSES}/k1`)?.score).toBe(50);
    expect(last('set', `${GRADES}/k1`)).toMatchObject({
      score: 50,
      isCorrect: { q0: true, q1: false },
      attempt: 2,
    });
  });

  it('unpublish keeps the score and clears the published fields', async () => {
    docs[`${RESPONSES}/k1`] = completed({
      score: 50,
      scorePoints: { earned: 1, possible: 2, attempt: 2 },
      grading: { q1: grade },
      answers: [
        { questionId: 'q0', answer: 'a', answeredAt: 1, isCorrect: true },
      ],
    });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.unpublishAssignmentScores(ASSIGNMENT_ID);
    });
    expect(last('set', `${GRADES}/k1`)).toEqual({
      score: 50,
      scorePoints: { earned: 1, possible: 2, attempt: 2 },
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('hiding a student clears the published fields and keeps the grade stamp', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: 50 });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.hideResultsForStudents(ASSIGNMENT_ID, ['k1']);
    });
    expect(last('set', `${GRADES}/k1`)).toEqual({
      isCorrect: DELETE_FIELD_SENTINEL,
      grading: DELETE_FIELD_SENTINEL,
    });
  });
});

describe('deleteAssignment', () => {
  it('deletes each grade doc with its response', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: 50 });
    const { result } = renderHook(() => useQuizAssignments(TEACHER_UID));
    await act(async () => {
      await result.current.deleteAssignment(ASSIGNMENT_ID);
    });
    const deleted = writes.filter((w) => w.kind === 'delete').map((w) => w.ref);
    expect(deleted).toEqual(
      expect.arrayContaining([`${RESPONSES}/k1`, `${GRADES}/k1`])
    );
  });
});

describe('rescoring writers write the grade doc beside the response', () => {
  beforeEach(() => {
    docs[SESSION] = {
      teacherUid: TEACHER_UID,
      scoreVisibility: 'score-and-responses',
    };
  });

  it('asks the server to rescore earlier attempts after accepting', async () => {
    const accept = () =>
      acceptFibAnswer({
        sessionId: ASSIGNMENT_ID,
        questionId: 'q1',
        answer: 'a',
        quiz: quizData,
      });
    rescoreQuizAttempts.mockResolvedValueOnce({ failures: 0 });
    await expect(accept()).resolves.toBe(true);
    expect(rescoreQuizAttempts).toHaveBeenCalledWith(ASSIGNMENT_ID, 'q1');
    rescoreQuizAttempts.mockResolvedValueOnce({ failures: 1 });
    await expect(accept()).resolves.toBe(false);
    rescoreQuizAttempts.mockRejectedValueOnce(new Error('offline'));
    await expect(accept()).resolves.toBe(false);
  });

  it('accepting a fill-in answer rescores both docs', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: 0 });
    await acceptFibAnswer({
      sessionId: ASSIGNMENT_ID,
      questionId: 'q1',
      answer: 'a',
      quiz: quizData,
    });
    const response = last('update', `${RESPONSES}/k1`);
    expect(last('set', `${GRADES}/k1`)).toMatchObject({
      score: response?.score,
      scorePoints: response?.scorePoints,
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('accepting a fill-in answer scores a response a new scan cleared', async () => {
    docs[`${RESPONSES}/k1`] = completed({
      score: null,
      scoreClearedBy: 'newScan',
    });
    await acceptFibAnswer({
      sessionId: ASSIGNMENT_ID,
      questionId: 'q1',
      answer: 'a',
      quiz: quizData,
    });
    const response = last('update', `${RESPONSES}/k1`);
    expect(response).toMatchObject({
      score: expect.any(Number),
      scoreClearedBy: null,
    });
    expect(response?.answers).toContainEqual(
      expect.objectContaining({ questionId: 'q0', isCorrect: true })
    );
    expect(last('set', `${GRADES}/k1`)).toMatchObject({
      score: response?.score,
    });
  });

  it('accepting a fill-in answer leaves an unmarked pending score alone', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: null });
    await acceptFibAnswer({
      sessionId: ASSIGNMENT_ID,
      questionId: 'q1',
      answer: 'a',
      quiz: quizData,
    });
    expect(last('update', `${RESPONSES}/k1`)).toBeUndefined();
  });

  it('a section count change rescores both docs', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: 0 });
    docs[SESSION] = {
      ...docs[SESSION],
      sections: [{ id: 'sec', title: 'Part A', questionIds: ['q0', 'q1'] }],
    };
    await applySectionCounts({
      sessionId: ASSIGNMENT_ID,
      changes: new Map([['sec', { chooseCount: 1 }]]),
      quiz: quizData,
    });
    const response = last('update', `${RESPONSES}/k1`);
    expect(response).toBeDefined();
    expect(last('set', `${GRADES}/k1`)).toMatchObject({
      score: response?.score,
      attempt: 2,
    });
  });

  it('a new count reaches earlier work together with its parts', async () => {
    docs[SESSION] = {
      ...docs[SESSION],
      sections: [
        {
          id: 'sec',
          title: 'Part A',
          chooseCount: 2,
          questionIds: ['q0', 'q1', 'q2'],
        },
      ],
    };
    const changes = new Map([['sec', { chooseCount: 1 }]]);
    const quiz = {
      ...quizData,
      questions: ['q0', 'q1', 'q2'].map((id) => ({
        ...quizData.questions[0],
        id,
        ...(id === 'q2' ? {} : { partGroup: 'g' }),
      })),
    };
    expect(await sessionNeedsCounts(ASSIGNMENT_ID, changes, quiz)).toBe(true);
    await applySectionCounts({ sessionId: ASSIGNMENT_ID, changes, quiz });
    expect(updateDoc).toHaveBeenCalledWith(SESSION, {
      sections: [
        expect.objectContaining({
          chooseCount: 1,
          partGroups: { q0: 'g', q1: 'g' },
        }),
      ],
    });
  });

  it('marking a section not scored drops its points and verdicts', async () => {
    docs[`${RESPONSES}/k1`] = completed({
      score: 50,
      answers: [
        { questionId: 'q0', answer: 'a', answeredAt: 1, isCorrect: true },
        { questionId: 'q1', answer: 'a', answeredAt: 2, isCorrect: false },
      ],
    });
    docs[SESSION] = {
      ...docs[SESSION],
      sections: [{ id: 'sec', title: 'Part B', questionIds: ['q1'] }],
    };
    await applySectionCounts({
      sessionId: ASSIGNMENT_ID,
      changes: new Map([['sec', { notScored: true, awardPoints: 2 }]]),
      quiz: quizData,
    });
    const response = last('update', `${RESPONSES}/k1`);
    expect(response).toMatchObject({
      score: 100,
      scorePoints: { earned: 3, possible: 3, attempt: 2 },
    });
    expect(
      (response?.answers as QuizResponse['answers']).map((a) => a.isCorrect)
    ).toEqual([true, undefined]);
    expect(last('set', `${GRADES}/k1`)).toMatchObject({
      score: 100,
      isCorrect: { q0: true },
    });
    expect(updateDoc).toHaveBeenCalledWith(SESSION, {
      sections: [
        {
          id: 'sec',
          title: 'Part B',
          questionIds: ['q1'],
          notScored: true,
          awardPoints: 2,
        },
      ],
    });
  });

  it('scoring a section again restores a published score that had none', async () => {
    const sections = [
      { id: 'sec', title: 'All', questionIds: ['q0', 'q1'], notScored: true },
    ];
    docs[`${RESPONSES}/k1`] = completed();
    docs[SESSION] = { ...docs[SESSION], sections };
    docs[`users/${TEACHER_UID}/quiz_assignments/${ASSIGNMENT_ID}`] = {
      scoreVisibility: 'score-and-responses',
    };
    (updateDoc as Mock).mockImplementation((ref: string, data: object) => {
      docs[ref] = { ...docs[ref], ...data };
      return Promise.resolve();
    });
    await applySectionCounts({
      sessionId: ASSIGNMENT_ID,
      changes: new Map([['sec', { notScored: false, awardPoints: 0 }]]),
      quiz: quizData,
    });
    expect(last('update', `${RESPONSES}/k1`)?.score).toBe(50);
    expect(last('set', `${GRADES}/k1`)?.score).toBe(50);
  });

  it('saving counted choices rescores both docs and keeps verdicts off both when the response had none', async () => {
    docs[`${RESPONSES}/k1`] = completed({ score: 50 });
    docs[SESSION] = {
      ...docs[SESSION],
      sections: [
        {
          id: 'sec',
          title: 'Part A',
          chooseCount: 1,
          questionIds: ['q0', 'q1'],
        },
      ],
    };
    await saveCountedChoices({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      sectionId: 'sec',
      picked: ['q0'],
      quiz: quizData,
    });
    const response = last('update', `${RESPONSES}/k1`);
    expect(response?.score).toBe(100);
    expect(last('set', `${GRADES}/k1`)).toEqual({
      score: 100,
      scorePoints: response?.scorePoints,
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });
});

describe('writeQuizGrading', () => {
  it('writes the grade to both docs when responses are shown', async () => {
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade,
      response: completed() as QuizResponse,
      classVisibility: 'score-and-responses',
    });
    expect(writes[0]).toMatchObject({ kind: 'update', ref: `${RESPONSES}/k1` });
    expect((writes[0].data as unknown[])[1]).toBe(grade);
    expect(last('set', `${GRADES}/k1`)).toEqual({
      grading: { q1: grade },
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('merges into a grade doc that belongs to this submission', async () => {
    docs[`${GRADES}/k1`] = { score: 50, attempt: 2, updatedAt: Date.now() };
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade,
      response: completed() as QuizResponse,
      classVisibility: 'score-and-responses',
    });
    const write = writes.find((w) => w.ref === `${GRADES}/k1`);
    expect(write?.options).toEqual({ merge: true });
  });

  it('judges the grade doc against the response as it is now', async () => {
    docs[`${RESPONSES}/k1`] = completed({ completedAttempts: 3 });
    docs[`${GRADES}/k1`] = { score: 90, attempt: 2, updatedAt: Date.now() };
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade,
      response: completed() as QuizResponse,
      classVisibility: 'score-and-responses',
    });
    const write = writes.find((w) => w.ref === `${GRADES}/k1`);
    expect(write?.options).toBeUndefined();
    expect(write?.data).toEqual({
      grading: { q1: grade },
      attempt: 3,
      updatedAt: expect.any(Number),
    });
  });

  it('replaces a grade doc left from an earlier attempt', async () => {
    docs[`${GRADES}/k1`] = {
      score: 90,
      isCorrect: { q0: true },
      attempt: 1,
      updatedAt: 5,
    };
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade,
      response: completed() as QuizResponse,
      classVisibility: 'score-and-responses',
    });
    const write = writes.find((w) => w.ref === `${GRADES}/k1`);
    expect(write?.options).toBeUndefined();
    expect(write?.data).toEqual({
      grading: { q1: grade },
      attempt: 2,
      updatedAt: expect.any(Number),
    });
  });

  it('writes only the response while responses are not shown', async () => {
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade: null,
      response: completed() as QuizResponse,
      classVisibility: 'score-only',
    });
    expect(writes).toHaveLength(1);
    expect((writes[0].data as unknown[])[1]).toBe(DELETE_FIELD_SENTINEL);
  });

  it('clears a grade left on the grade doc after responses stop being shown', async () => {
    docs[`${GRADES}/k1`] = {
      attempt: 2,
      updatedAt: 10,
      grading: { q1: grade, q0: grade },
    };
    await writeQuizGrading({
      sessionId: ASSIGNMENT_ID,
      responseKey: 'k1',
      gradingKey: 'q1',
      grade: null,
      response: completed() as QuizResponse,
      classVisibility: 'none',
    });
    expect(writes.map((w) => w.ref)).toEqual([
      `${RESPONSES}/k1`,
      `${GRADES}/k1`,
    ]);
    const [path, value] = writes[1].data as [{ segments: string[] }, unknown];
    expect(path.segments).toEqual(['grading', 'q1']);
    expect(value).toBe(DELETE_FIELD_SENTINEL);
  });

  it('fails a clear whose grade doc read fails and writes neither doc', async () => {
    (getDoc as Mock).mockRejectedValueOnce(new Error('unavailable'));
    await expect(
      writeQuizGrading({
        sessionId: ASSIGNMENT_ID,
        responseKey: 'k1',
        gradingKey: 'q1',
        grade: null,
        response: completed() as QuizResponse,
        classVisibility: 'none',
      })
    ).rejects.toThrow('unavailable');
    expect(writes).toHaveLength(0);
  });
});

describe('commitResponsePatches', () => {
  it('counts each grade doc write toward the batch limit', async () => {
    const batches: number[] = [];
    (writeBatch as Mock).mockImplementation(() => {
      let ops = 0;
      return {
        update: () => (ops += 1),
        set: () => (ops += 1),
        delete: () => (ops += 1),
        commit: vi.fn(() => {
          batches.push(ops);
          return Promise.resolve();
        }),
      };
    });
    const patches = Array.from({ length: 450 }, (_, i) => ({
      ref: `${RESPONSES}/k${i}` as never,
      patch: { score: 1 },
      grade: { ref: `${GRADES}/k${i}` as never, data: null },
    }));
    await commitResponsePatches(writeBatch({} as never), 2, patches);
    expect(batches.every((n) => n <= 400)).toBe(true);
    expect(batches.reduce((a, b) => a + b, 0)).toBe(900);
  });
});
