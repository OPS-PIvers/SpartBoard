import { describe, expect, it, vi } from 'vitest';
import { saveRubricToBanks } from '@/hooks/bankRubricSave';
import type { QuizQuestion, Rubric } from '@/types';

const rubric = (points: number): Rubric => ({
  id: 'r1',
  title: 'Essay',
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

let nextBank = 0;
function fakeBank(points = 4) {
  const id = `bank-${++nextBank}`;
  const state = { questions: [essay(rubric(points))], saves: 0 };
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
  const save = (from: number, to: number) =>
    saveRubricToBanks({
      uid: 't1',
      banks: [{ id, slotPoints: [to] }],
      drawn: [{ id: 'q1', type: 'free-response', replaced: [rubric(from)] }],
      rubric: rubric(to),
      editBankQuestions,
    });
  const total = () =>
    state.questions[0].rubricSnapshot?.criteria[0].levels[1].points;
  return { state, editBankQuestions, save, total };
}

describe('saveRubricToBanks', () => {
  it('runs two quick saves in order, so the last edit wins', async () => {
    const bank = fakeBank();
    await Promise.all([bank.save(4, 6), bank.save(4, 8)]);
    expect(bank.total()).toBe(8);
    expect(bank.state.saves).toBe(2);
  });

  it('writes once for the same edit saved twice', async () => {
    const bank = fakeBank();
    await Promise.all([bank.save(4, 6), bank.save(4, 6)]);
    expect(bank.state.saves).toBe(1);
  });

  it('catches the bank up on the next edit after a failed save', async () => {
    const bank = fakeBank();
    bank.editBankQuestions.mockRejectedValueOnce(new Error('offline'));
    await expect(bank.save(4, 6)).rejects.toThrow('offline');
    expect(bank.total()).toBe(4);
    await bank.save(6, 8);
    expect(bank.total()).toBe(8);
  });

  it('saves again when a failed save had already reached the file', async () => {
    const bank = fakeBank();
    bank.editBankQuestions.mockImplementationOnce((_id, edit) => {
      bank.state.questions = edit(bank.state.questions) ?? [];
      return Promise.reject(new Error('shared copy failed'));
    });
    await expect(bank.save(4, 6)).rejects.toThrow('shared copy failed');
    await bank.save(6, 6);
    expect(bank.state.saves).toBe(1);
  });

  it('keeps a bank edit made between two rubric edits', async () => {
    const bank = fakeBank();
    await bank.save(4, 6);
    bank.state.questions = [essay(rubric(5))];
    await bank.save(6, 8);
    expect(bank.total()).toBe(5);
    await bank.save(8, 9);
    expect(bank.total()).toBe(5);
  });

  it('saves the other banks when one fails', async () => {
    const good = fakeBank();
    const goodId = `bank-${nextBank}`;
    await expect(
      saveRubricToBanks({
        uid: 't1',
        banks: ['bad', goodId].map((id) => ({ id, slotPoints: [6] })),
        drawn: [{ id: 'q1', type: 'free-response', replaced: [rubric(4)] }],
        rubric: rubric(6),
        editBankQuestions: (id, edit) =>
          id === 'bad'
            ? Promise.reject(new Error('offline'))
            : good.editBankQuestions(id, edit),
      })
    ).rejects.toThrow('offline');
    expect(good.total()).toBe(6);
  });
});
