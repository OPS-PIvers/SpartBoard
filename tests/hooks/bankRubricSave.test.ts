import { describe, expect, it, vi } from 'vitest';
import {
  saveRubricToBanks,
  type RubricEditSource,
} from '@/hooks/bankRubricSave';
import type { QuizQuestion, Rubric } from '@/types';

const rubric = (title: string, points = 4): Rubric => ({
  id: 'r1',
  title,
  createdAt: 1,
  updatedAt: 1,
  criteria: [
    {
      id: 'c1',
      name: 'Ideas',
      levels: [
        { id: 'l0', label: 'None', points: 0 },
        { id: 'l1', label: 'Full', points },
      ],
    },
  ],
});
const essay = (snapshot: Rubric): QuizQuestion => ({
  id: 'q1',
  type: 'free-response',
  text: 'Why?',
  timeLimit: 0,
  correctAnswer: '',
  incorrectAnswers: [],
  rubricSnapshot: snapshot,
});

const QUIZ_1: RubricEditSource = { quizId: 'quiz-1', assignmentId: 'a1' };
const SAME_QUIZ: RubricEditSource = { quizId: 'quiz-1', assignmentId: 'a2' };
const QUIZ_2: RubricEditSource = { quizId: 'quiz-2', assignmentId: 'a3' };

let nextBank = 0;
function fakeBank() {
  const id = `bank-${++nextBank}`;
  const state = { questions: [essay(rubric('A'))], saves: 0 };
  const editBankQuestions = vi.fn(
    async (
      _bankId: string,
      edit: (qs: QuizQuestion[]) => QuizQuestion[] | null
    ) => {
      const next = edit(state.questions);
      await Promise.resolve();
      if (!next) return;
      state.questions = next;
      state.saves += 1;
    }
  );
  const save = (
    from: Rubric,
    to: Rubric,
    saveWith = saveRubricToBanks,
    source: RubricEditSource = QUIZ_1
  ) =>
    saveWith({
      uid: 't1',
      source,
      bankIds: [id],
      drawn: [{ id: 'q1', type: 'free-response', replaced: [from] }],
      rubric: to,
      editBankQuestions,
    });
  const title = () => state.questions[0].rubricSnapshot?.title;
  return { id, state, editBankQuestions, save, title };
}
const [A, B, C, D] = ['A', 'B', 'C', 'D'].map((t) => rubric(t));
const NEW_TOTAL = rubric('B', 8);

describe('saveRubricToBanks', () => {
  it('runs two quick saves in order, so the last edit wins', async () => {
    const bank = fakeBank();
    await Promise.all([bank.save(A, B), bank.save(A, C)]);
    expect(bank.title()).toBe('C');
    expect(bank.state.saves).toBe(2);
  });

  it('writes once for the same edit saved twice', async () => {
    const bank = fakeBank();
    await Promise.all([bank.save(A, B), bank.save(A, B)]);
    expect(bank.state.saves).toBe(1);
  });

  it('catches the bank up on the next edit after a failed save', async () => {
    const bank = fakeBank();
    bank.editBankQuestions.mockRejectedValueOnce(new Error('offline'));
    await expect(bank.save(A, B)).rejects.toThrow('offline');
    expect(bank.title()).toBe('A');
    await bank.save(B, C);
    expect(bank.title()).toBe('C');
  });

  it('saves again when a failed save had already reached the file', async () => {
    const bank = fakeBank();
    bank.editBankQuestions.mockImplementationOnce((_id, edit) => {
      bank.state.questions = edit(bank.state.questions) ?? [];
      return Promise.reject(new Error('shared copy failed'));
    });
    await expect(bank.save(A, B)).rejects.toThrow('shared copy failed');
    await bank.save(B, B);
    expect(bank.state.saves).toBe(1);
  });

  it('keeps a bank edit made between two rubric edits', async () => {
    const bank = fakeBank();
    await bank.save(A, B);
    bank.state.questions = [essay(rubric('Bank'))];
    await bank.save(B, C);
    await bank.save(C, D);
    expect(bank.title()).toBe('Bank');
  });

  it('saves again once a total changed from 4 to 8 is back at 4', async () => {
    const bank = fakeBank();
    await bank.save(A, NEW_TOTAL);
    expect(bank.title()).toBe('A');
    await bank.save(NEW_TOTAL, C);
    expect(bank.title()).toBe('C');
    await bank.save(C, D);
    expect(bank.title()).toBe('D');
  });

  it('keeps a bank edit made while the total was 8', async () => {
    const bank = fakeBank();
    await bank.save(A, NEW_TOTAL);
    bank.state.questions = [essay(rubric('Bank'))];
    await bank.save(NEW_TOTAL, C);
    expect(bank.title()).toBe('Bank');
  });

  it('treats the bank as edited when the page reloads while the total is 8', async () => {
    const bank = fakeBank();
    await bank.save(A, NEW_TOTAL);
    vi.resetModules();
    const reloaded = await import('@/hooks/bankRubricSave');
    await bank.save(NEW_TOTAL, C, reloaded.saveRubricToBanks);
    expect(bank.title()).toBe('A');
  });

  it('keeps an edit saved from another quiz that drew the same question', async () => {
    const bank = fakeBank();
    await bank.save(A, B, saveRubricToBanks, QUIZ_1);
    await bank.save(A, C, saveRubricToBanks, QUIZ_2);
    expect(bank.title()).toBe('B');
    await bank.save(B, D, saveRubricToBanks, QUIZ_1);
    expect(bank.title()).toBe('D');
  });

  it('catches up from another assignment of the quiz after a failed save', async () => {
    const bank = fakeBank();
    bank.editBankQuestions.mockRejectedValueOnce(new Error('offline'));
    await expect(bank.save(A, B)).rejects.toThrow('offline');
    await bank.save(B, C, saveRubricToBanks, SAME_QUIZ);
    expect(bank.title()).toBe('C');
  });

  it('keeps an edit that another assignment of the quiz never received', async () => {
    const bank = fakeBank();
    await bank.save(A, B);
    await bank.save(A, C, saveRubricToBanks, SAME_QUIZ);
    expect(bank.title()).toBe('B');
    await bank.save(B, D);
    expect(bank.title()).toBe('D');
  });

  it('saves the other banks when one fails', async () => {
    const good = fakeBank();
    await expect(
      saveRubricToBanks({
        uid: 't1',
        source: QUIZ_1,
        bankIds: ['bad', good.id],
        drawn: [{ id: 'q1', type: 'free-response', replaced: [A] }],
        rubric: B,
        editBankQuestions: (id, edit) =>
          id === 'bad'
            ? Promise.reject(new Error('offline'))
            : good.editBankQuestions(id, edit),
      })
    ).rejects.toThrow('offline');
    expect(good.title()).toBe('B');
  });
});
