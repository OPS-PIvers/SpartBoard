import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getDoc, setDoc } from 'firebase/firestore';
import { refreshScoreOnSubmitKey } from '@/hooks/quizAssignments/refreshScoreKey';
import { applyCurrentAnswerKeys } from '@/utils/quizAssignBankDraw';
import { buildScoreOnSubmitKey } from '@/utils/quizScoreOnSubmit';
import type { QuizData, QuizQuestion } from '@/types';

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((...parts: unknown[]) => parts.slice(1).join('/')),
  getDoc: vi.fn(),
  setDoc: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('@/hooks/quizAssignments/writers', () => ({
  QUIZ_ASSIGNMENTS_COLLECTION: 'quiz_assignments',
}));

const fib = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  id: 'q1',
  type: 'FIB',
  text: 'The sky is {{blue}} and {{wide}}',
  correctAnswer: 'blue|wide',
  incorrectAnswers: [],
  timeLimit: 0,
  points: 3,
  ...over,
});

const quiz = (q: QuizQuestion): QuizData =>
  ({ id: 'quiz', title: 'T', questions: [q] }) as unknown as QuizData;

const snap = (data: unknown) => ({
  exists: () => data !== undefined,
  data: () => data,
});

const getDocMock = getDoc as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.mocked(setDoc).mockClear();
  getDocMock.mockReset();
});

// The frozen copy at assign, with the library's later edit laid over it.
const current = applyCurrentAnswerKeys(
  quiz(fib()),
  quiz(fib({ allowPartialCredit: true, points: 5 })),
  new Map()
);

describe('refreshScoreOnSubmitKey', () => {
  it('writes today’s partial credit and points into a frozen assignment’s key', async () => {
    getDocMock
      .mockResolvedValueOnce(snap({ frozenDriveFileId: 'frozen' }))
      .mockResolvedValueOnce(
        snap({ questions: buildScoreOnSubmitKey([fib()]) })
      );
    expect(await refreshScoreOnSubmitKey('t1', 'a1', current)).toBe(true);
    const written = vi.mocked(setDoc).mock.calls[0][1] as {
      questions: { points: number; allowPartialCredit?: boolean }[];
    };
    expect(written.questions[0]).toMatchObject({
      points: 5,
      allowPartialCredit: true,
    });
  });

  it('leaves an unchanged key alone', async () => {
    getDocMock
      .mockResolvedValueOnce(snap({ frozenDriveFileId: 'frozen' }))
      .mockResolvedValueOnce(
        snap({ questions: buildScoreOnSubmitKey(current.questions) })
      );
    expect(await refreshScoreOnSubmitKey('t1', 'a1', current)).toBe(false);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('skips an assignment with no frozen copy', async () => {
    getDocMock.mockResolvedValueOnce(snap({}));
    expect(await refreshScoreOnSubmitKey('t1', 'a1', current)).toBe(false);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('skips a quiz whose current keys did not load', async () => {
    expect(await refreshScoreOnSubmitKey('t1', 'a1', quiz(fib()))).toBe(false);
    expect(getDoc).not.toHaveBeenCalled();
  });
});
