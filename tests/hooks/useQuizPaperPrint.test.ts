import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQuizPaperPrint } from '@/hooks/useQuizPaperPrint';
import {
  getPaperBatch,
  listPaperBatchesForQuiz,
  savePrintedCopyBatch,
} from '@/utils/paperBatchStore';
import type {
  ClassRoster,
  PaperBatch,
  QuizAssignment,
  QuizData,
  QuizMetadata,
} from '@/types';

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/utils/paperBatchStore', () => ({
  getPaperBatch: vi.fn(() => Promise.resolve(null)),
  listPaperBatchesForQuiz: vi.fn(),
  savePrintedCopyBatch: vi.fn(() => Promise.resolve()),
}));

type Args = Parameters<typeof useQuizPaperPrint>[0];

const quiz = {
  id: 'q1',
  title: 'Cells',
  questions: [
    {
      id: 'x',
      type: 'MC',
      text: 'Q',
      correctAnswer: 'A',
      incorrectAnswers: [],
    },
  ],
} as unknown as QuizData;
const meta = { id: 'q1', driveFileId: 'library-1' } as QuizMetadata;
const roster = {
  id: 'r1',
  name: 'Hour 1',
  students: [
    { id: 's1', firstName: 'Ada', lastName: 'Lovelace', pin: '1' },
    { id: 's2', firstName: 'Alan', lastName: 'Turing', pin: '2' },
  ],
} as unknown as ClassRoster;
const assignment = (over: Partial<QuizAssignment> = {}): QuizAssignment =>
  ({
    id: 'a1',
    quizId: 'q1',
    quizTitle: 'Cells',
    rosterIds: ['r1'],
    ...over,
  }) as QuizAssignment;
const batch = (id: string): PaperBatch =>
  ({ id, quizId: 'q1', createdAt: 1, seats: {} }) as unknown as PaperBatch;

describe('useQuizPaperPrint (paper copies and reprints)', () => {
  const addToast = vi.fn();
  const loadAnswerKeyQuiz = vi.fn<Args['loadAnswerKeyQuiz']>();
  const render = (assignments = [assignment()]) =>
    renderHook(() =>
      useQuizPaperPrint({
        user: { uid: 't1' } as Args['user'],
        quizzes: [meta],
        assignments,
        rosters: [roster],
        addToast,
        loadQuiz: () => Promise.resolve(quiz),
        loadAnswerKeyQuiz,
        translationLoader: () => null,
      })
    ).result;

  beforeEach(() => {
    vi.clearAllMocks();
    loadAnswerKeyQuiz.mockResolvedValue(quiz);
    vi.mocked(listPaperBatchesForQuiz).mockResolvedValue([]);
  });

  it('queues a blank copy for the whole class and saves its record', async () => {
    const result = render();
    await act(() => result.current.printPaperCopies(assignment()));
    expect(result.current.printedQueue?.assignmentId).toBe('a1');
    expect(result.current.printedQueue?.groups).toHaveLength(1);
    expect(result.current.printedQueue?.groups[0].pickable).toEqual([
      { rosterId: 'r1', studentId: 's1' },
      { rosterId: 'r1', studentId: 's2' },
    ]);
    await act(() => result.current.savePrintedBatch(batch('b1')));
    expect(savePrintedCopyBatch).toHaveBeenCalledWith(
      't1',
      'a1',
      expect.objectContaining({
        id: 'b1',
        printedGroup: expect.objectContaining({ blank: true }) as unknown,
      })
    );
  });

  it('lists the students of a paper assignment that saved no classes', async () => {
    const everyone = [
      { rosterId: 'r1', studentId: 's1' },
      { rosterId: 'r1', studentId: 's2' },
    ];
    const paper = assignment({
      rosterIds: undefined,
      paperBatchId: 'b1',
      periodNames: ['Hour 1'],
    });
    vi.mocked(getPaperBatch).mockResolvedValueOnce({
      ...batch('b1'),
      rosterIds: ['r1'],
    });
    const result = render([paper]);
    await act(() =>
      result.current.printPaperCopies({ ...paper, periodNames: ['Renamed'] })
    );
    expect(result.current.printedQueue?.groups[0].pickable).toEqual(everyone);

    vi.mocked(getPaperBatch).mockResolvedValueOnce(null);
    await act(() => result.current.printPaperCopies(paper));
    expect(result.current.printedQueue?.groups[0].pickable).toEqual(everyone);
  });

  it('names one student’s copy and keeps the questions it serves', async () => {
    const result = render();
    const seat = {
      rosterId: 'r1',
      studentId: 's1',
      refKey: null,
      studentUid: 'u1',
      name: 'Ada',
    };
    await act(() =>
      result.current.printStudentCopy(
        assignment({ overridesByStudentUid: { u1: { questionIds: ['x'] } } }),
        seat
      )
    );
    expect(result.current.printedQueue?.groups[0].studentName).toBe(
      'Lovelace, Ada'
    );
    await act(() => result.current.savePrintedBatch(batch('b1')));
    expect(savePrintedCopyBatch).toHaveBeenCalledWith(
      't1',
      'a1',
      expect.objectContaining({
        versions: [{ label: '', servedQuestionIds: ['x'], swaps: {} }],
      })
    );
  });

  it('adds modified copies behind the one being printed', async () => {
    const result = render();
    await act(() => result.current.printPaperCopies(assignment()));
    await act(() =>
      result.current.printModifiedCopies('a1', [
        { rosterId: 'r1', studentId: 's2' },
        { rosterId: 'r1', studentId: 'gone' },
      ])
    );
    expect(
      result.current.printedQueue?.groups.map((g) => g.studentName)
    ).toEqual([undefined, 'Turing, Alan']);
  });

  it('reprints the assignment’s own stack', async () => {
    vi.mocked(listPaperBatchesForQuiz).mockResolvedValue([
      batch('b1'),
      batch('b2'),
    ]);
    const result = render();
    await act(() =>
      result.current.reprintSheets(assignment({ paperBatchId: 'b2' }))
    );
    expect(result.current.paperReprint).toMatchObject({
      batch: { id: 'b2' },
      writtenOnly: false,
    });
  });

  it('says so when the sheets are gone', async () => {
    const result = render();
    await act(() =>
      result.current.reprintSheets(assignment({ paperBatchId: 'b2' }))
    );
    expect(addToast).toHaveBeenCalledWith(
      'Could not find these response sheets.',
      'error'
    );
  });

  it('stands in for a quiz that left the library', () => {
    expect(
      render().current.paperAssignmentMeta(
        assignment({ quizId: 'gone', quizDriveFileId: 'old', createdAt: 7 })
      )
    ).toMatchObject({ id: 'gone', title: 'Cells', driveFileId: 'old' });
  });
});
