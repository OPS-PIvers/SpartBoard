import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';
import { endKeptListeners } from '@/utils/keptListeners';
import { bankSlotKey, type BankContent } from '@/utils/questionBanks';
import { gradingKeyOf } from '@/components/widgets/QuizWidget/components/assignedGradingQuiz';
import { useQuizAssignedRows } from '@/components/widgets/QuizWidget/components/QuizAssignedTab';

const listeners = vi.hoisted(() => new Map<string, (snap: unknown) => void>());
const access = vi.hoisted(() => ({ sectionScoring: true }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    featurePermissions: [],
    canAccessFeature: () => access.sectionScoring,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => {
  const path = (_db: unknown, ...parts: string[]) => parts.join('/');
  return {
    collection: vi.fn(path),
    doc: vi.fn(path),
    updateDoc: vi.fn(),
    writeBatch: vi.fn(),
    FieldPath: vi.fn(),
    onSnapshot: vi.fn((ref: string, next: (snap: unknown) => void) => {
      listeners.set(ref, next);
      return () => listeners.delete(ref);
    }),
  };
});

const RESPONSES = 'quiz_sessions/a1/responses';
const GRADES = 'quiz_sessions/a1/grades';
const SESSION = 'quiz_sessions/a1';
const section = { id: 's', title: 'Survey', questionIds: ['q1'] };
const assignments = [
  {
    id: 'a1',
    quizId: 'quiz-1',
    quizTitle: 'Fractions',
    status: 'active',
    sessionMode: 'student',
  } as QuizAssignment,
];
const quizzes = [{ id: 'quiz-1', updatedAt: 1 } as QuizMetadata];
const loadQuizFile = () =>
  Promise.resolve({
    questions: [{ id: 'q1', type: 'free-response', text: 'Why?' }],
    sections: [{ id: 's', title: 'Survey' }],
    order: [
      { kind: 'section', id: 's' },
      { kind: 'question', id: 'q1' },
    ],
  } as unknown as QuizData);
const load = { loadQuizFile };

const emit = (path: string, snap: unknown) =>
  act(() => listeners.get(path)?.(snap));
const emitSections = (sections: object[]) =>
  emit(SESSION, { exists: () => true, data: () => ({ sections }) });

describe('Assigned rows with session sections', () => {
  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    access.sectionScoring = true;
  });

  const submitOne = () =>
    emit(RESPONSES, {
      docs: [
        {
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [{ questionId: 'q1', answer: 'Because', answeredAt: 1 }],
          }),
        },
      ],
    });

  it('opens no session listener without section scoring', async () => {
    access.sectionScoring = false;
    const { result } = renderHook(() =>
      useQuizAssignedRows(assignments, quizzes, load, [])
    );
    submitOne();
    await waitFor(() => expect(result.current.rows[0].needsGrading).toBe(1));
    expect(listeners.has(SESSION)).toBe(false);
  });

  it('counts grading by the sections the assignment was given', async () => {
    const { result } = renderHook(() =>
      useQuizAssignedRows(assignments, quizzes, load, [])
    );
    expect(listeners.has(SESSION)).toBe(false);
    submitOne();
    const needs = () => result.current.rows[0].needsGrading;
    await waitFor(() => expect(needs()).toBe(1));
    emitSections([{ ...section, notScored: true }]);
    expect(needs()).toBe(0);
    emitSections([section]);
    expect(needs()).toBe(1);
  });
});

describe('Assigned rows with grade docs', () => {
  const essayGrade = { pointsAwarded: 1, gradedBy: 't', gradedAt: 2 };
  const submit = (status: string) =>
    emit(RESPONSES, {
      docs: [
        {
          id: 's1',
          data: () => ({
            studentUid: 's1',
            status,
            submittedAt: 1,
            completedAttempts: 1,
            answers: [{ questionId: 'q1', answer: 'Because', answeredAt: 1 }],
          }),
        },
      ],
    });
  const rows = () =>
    renderHook(() => useQuizAssignedRows(assignments, quizzes, load, []));

  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    access.sectionScoring = false;
  });

  it('listens for grade docs only once a response is completed', async () => {
    rows();
    submit('in-progress');
    expect(listeners.has(GRADES)).toBe(false);
    submit('completed');
    await waitFor(() => expect(listeners.has(GRADES)).toBe(true));
    submit('in-progress');
    await waitFor(() => expect(listeners.has(GRADES)).toBe(false));
  });

  it('counts a mark held only on the grade doc, and forgets it once the listener closes', async () => {
    const { result } = rows();
    const needs = () => result.current.rows[0].needsGrading;
    submit('completed');
    await waitFor(() => expect(needs()).toBe(1));
    emit(GRADES, {
      docs: [
        {
          id: 's1',
          data: () => ({
            grading: { q1: essayGrade },
            attempt: 1,
            updatedAt: 2,
          }),
        },
      ],
    });
    await waitFor(() => expect(needs()).toBeFalsy());
    submit('in-progress');
    submit('completed');
    await waitFor(() => expect(needs()).toBe(1));
  });
});

describe('Assigned rows score with the copy the class was given', () => {
  const mc = (id: string, extra: object = {}) => ({
    id,
    type: 'MC',
    text: id,
    timeLimit: 0,
    correctAnswer: 'Right',
    incorrectAnswers: ['Wrong'],
    ...extra,
  });
  const swapped = { correctAnswer: 'Wrong', incorrectAnswers: ['Right'] };
  const slot = { id: 'slot', bankId: 'bank', mode: 'random', count: 1 };
  const files: Record<string, object> = {
    lib: { questions: [mc('b')] },
    given: {
      questions: [mc('a', { partGroup: 'g' }), mc('b', { partGroup: 'g' })],
    },
    'lib-bank': {
      questions: [mc('b')],
      bankSlots: [slot],
      order: [
        { kind: 'question', id: 'b' },
        { kind: 'slot', id: 'slot' },
      ],
    },
  };
  const loadQuizFile = vi.fn((meta: QuizMetadata) =>
    files[meta.driveFileId]
      ? Promise.resolve(files[meta.driveFileId] as QuizData)
      : Promise.reject(new Error('File not found'))
  );
  const loadBanks = vi.fn((quiz: Pick<QuizData, 'bankSlots'>) =>
    Promise.resolve(
      new Map(
        (quiz.bankSlots ?? []).map((s) => [
          bankSlotKey(s),
          { id: 'bank', title: 'Bank', questions: [mc('a', swapped)] },
        ])
      ) as unknown as Map<string, BankContent>
    )
  );
  const loaders = { loadQuizFile, loadBanks };
  const row = (extra: object) =>
    [{ ...assignments[0], ...extra }] as QuizAssignment[];
  const quizMeta = (id: string, driveFileId: string) =>
    ({ id, updatedAt: 7, driveFileId }) as QuizMetadata;
  const metas = [
    quizMeta('quiz-1', 'lib'),
    quizMeta('quiz-bank', 'lib-bank'),
    quizMeta('quiz-shared', 'lib'),
  ];

  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    vi.clearAllMocks();
    access.sectionScoring = false;
  });

  const averages = async (list: QuizAssignment[]) => {
    const { result } = renderHook(() =>
      useQuizAssignedRows(list, metas, loaders, [])
    );
    for (const { id } of list)
      emit(`quiz_sessions/${id}/responses`, {
        docs: [
          {
            id: 's1',
            data: () => ({
              studentUid: 's1',
              status: 'completed',
              submittedAt: 1,
              completedAttempts: 1,
              answers: [
                { questionId: 'a', answer: 'Wrong', answeredAt: 1 },
                { questionId: 'b', answer: 'Right', answeredAt: 1 },
              ],
            }),
          },
        ],
      });
    const all = () =>
      result.current.rows.map((r) => r.status.classes[0].avgPct);
    await waitFor(() => expect(all()).not.toContain(null));
    return all();
  };

  it('counts a question later deleted from the library quiz', async () => {
    expect(await averages(row({ frozenDriveFileId: 'given' }))).toEqual([50]);
  });

  it('uses the library quiz when no copy was kept', async () => {
    expect(await averages(row({}))).toEqual([100]);
  });

  it('uses the library quiz when the copy cannot be read', async () => {
    expect(await averages(row({ frozenDriveFileId: 'gone' }))).toEqual([100]);
  });

  it('applies answer key fixes made in a question bank', async () => {
    const given = { quizId: 'quiz-bank', resolvedDriveFileId: 'given' };
    expect(await averages(row(given))).toEqual([100]);
  });

  it('downloads the library quiz once for many assignments', async () => {
    const list = ['a1', 'a2', 'a3'].flatMap((id) =>
      row({ id, quizId: 'quiz-shared', frozenDriveFileId: `missing-${id}` })
    );
    expect(await averages(list)).toEqual([100, 100, 100]);
    const library = loadQuizFile.mock.calls.filter(
      ([meta]) => meta.driveFileId === 'lib'
    );
    expect(library).toHaveLength(1);
  });
});

describe('Assigned rows with a partly filled rubric', () => {
  const rubricSnapshot = {
    id: 'r1',
    title: 'Essay',
    criteria: ['claim', 'evidence'].map((id) => ({
      id,
      name: id,
      levels: [{ id: `${id}-4`, label: 'Exceeds', points: 4 }],
    })),
  };
  const loadRubricFile = () =>
    Promise.resolve({
      questions: [
        {
          id: 'q1',
          type: 'free-response',
          text: 'Why?',
          points: 8,
          rubricSnapshot,
        },
      ],
    } as unknown as QuizData);
  const loadRubricQuiz = { loadQuizFile: loadRubricFile };
  const submitPartial = () =>
    emit(RESPONSES, {
      docs: [
        {
          id: 's1',
          data: () => ({
            studentUid: 's1',
            status: 'completed',
            answers: [{ questionId: 'q1', answer: 'Because', answeredAt: 1 }],
            grading: {
              q1: {
                pointsAwarded: 4,
                gradedBy: 't',
                gradedAt: 2,
                rubricScores: [
                  { criterionId: 'claim', levelId: 'claim-4', points: 4 },
                ],
              },
            },
          }),
        },
      ],
    });

  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    access.sectionScoring = false;
  });

  it('still counts it to grade on a finished assignment opened after a reload', async () => {
    const finished = [
      {
        ...assignments[0],
        id: 'a1',
        quizId: 'quiz-rubric',
        status: 'inactive',
        scoreVisibility: 'score-only',
      } as QuizAssignment,
    ];
    const metas = [{ id: 'quiz-rubric', updatedAt: 1 } as QuizMetadata];
    const { result } = renderHook(() =>
      useQuizAssignedRows(finished, metas, loadRubricQuiz, [])
    );
    expect(listeners.has(RESPONSES)).toBe(false);
    act(() => result.current.askCounts('a1'));
    submitPartial();
    await waitFor(() =>
      expect(result.current.rows[0].status.classes[0].toGrade).toBe(1)
    );
  });
});

describe('Assigned rows of one quiz where only some were synced', () => {
  const essay = (points: number) => ({
    questions: [{ id: 'q1', type: 'free-response', text: 'Why?', points }],
  });
  const metas = [
    { id: 'quiz-synced', updatedAt: 1, driveFileId: 'lib' } as QuizMetadata,
  ];
  const assigned = (id: string, points: [number, number][]) =>
    ({
      ...assignments[0],
      id,
      quizId: 'quiz-synced',
      syncedPoints: Object.fromEntries(
        points.map(([from, to]) => ['q1', { from: [from, to], to }])
      ),
    }) as QuizAssignment;
  const grades: Record<string, object> = {
    a1: { pointsAwarded: 7.5, pointsMax: 10 },
    a2: { pointsAwarded: 3, pointsMax: 4 },
    a3: { pointsAwarded: 3, pointsMax: 4 },
  };
  const synced = assigned('a1', [[4, 10]]);
  const unsynced = assigned('a2', []);
  const baselineOnly = assigned('a3', [[4, 4]]);

  beforeEach(() => {
    endKeptListeners();
    listeners.clear();
    access.sectionScoring = false;
  });

  it.each([
    ['synced first', [synced, unsynced, baselineOnly]],
    ['synced last', [baselineOnly, unsynced, synced]],
  ])('scores each row on its own points, %s', async (_name, list) => {
    const loaders = {
      loadQuizFile: () => Promise.resolve(essay(4) as unknown as QuizData),
    };
    const { result } = renderHook(() =>
      useQuizAssignedRows(list, metas, loaders, [])
    );
    for (const { id } of list)
      emit(`quiz_sessions/${id}/responses`, {
        docs: [
          {
            id: 's1',
            data: () => ({
              studentUid: 's1',
              status: 'completed',
              submittedAt: 1,
              completedAttempts: 1,
              answers: [{ questionId: 'q1', answer: 'Because', answeredAt: 1 }],
              grading: { q1: { ...grades[id], gradedBy: 't', gradedAt: 2 } },
            }),
          },
        ],
      });
    await waitFor(() =>
      expect(
        result.current.rows.map((r) => r.status.classes[0].avgPct)
      ).toEqual([75, 75, 75])
    );
  });

  it('shares one grading quiz until points really change', () => {
    expect(gradingKeyOf(baselineOnly)).toBe(gradingKeyOf(unsynced));
    expect(gradingKeyOf(synced)).not.toBe(gradingKeyOf(unsynced));
  });
});
