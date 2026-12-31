import type { QuizQuestion, Rubric } from '@/types';
import {
  applyRubricEditToBank,
  type DrawnRubricQuestion,
  type SlotBank,
} from '@/utils/bankRubricEdit';
import { sameRubricContent } from '@/utils/rubricPoints';

export type EditBankQuestions = (
  bankId: string,
  edit: (questions: QuizQuestion[]) => QuizQuestion[] | null
) => Promise<void>;

const replacedBySaves = new Map<string, Rubric[]>();
const unfinishedBanks = new Set<string>();
const bankQueues = new Map<string, Promise<void>>();

const addRubrics = (known: Rubric[], more: Rubric[]): Rubric[] =>
  more.reduce(
    (all, r) => (all.some((k) => sameRubricContent(k, r)) ? all : [...all, r]),
    known
  );

async function saveToBank(
  bankKey: string,
  bank: SlotBank,
  drawn: readonly DrawnRubricQuestion[],
  rubric: Rubric,
  editBankQuestions: EditBankQuestions
): Promise<void> {
  const keyOf = (questionId: string) =>
    [bankKey, questionId, rubric.id].join('|');
  const known = drawn.map((d) => ({
    ...d,
    replaced: addRubrics(replacedBySaves.get(keyOf(d.id)) ?? [], d.replaced),
  }));
  let kept = new Set<string>();
  try {
    await editBankQuestions(bank.id, (questions) => {
      const edit = applyRubricEditToBank(
        questions,
        known,
        rubric,
        bank.slotPoints
      );
      kept = new Set(edit.keptIds);
      return edit.changed || unfinishedBanks.has(bankKey)
        ? edit.questions
        : null;
    });
  } catch (err) {
    unfinishedBanks.add(bankKey);
    for (const d of known)
      replacedBySaves.set(keyOf(d.id), addRubrics(d.replaced, [rubric]));
    throw err;
  }
  unfinishedBanks.delete(bankKey);
  for (const d of known) {
    if (kept.has(d.id)) replacedBySaves.delete(keyOf(d.id));
    else replacedBySaves.set(keyOf(d.id), [rubric]);
  }
}

export async function saveRubricToBanks(opts: {
  uid: string;
  banks: readonly SlotBank[];
  drawn: readonly DrawnRubricQuestion[];
  rubric: Rubric;
  editBankQuestions: EditBankQuestions;
}): Promise<void> {
  const { uid, banks, drawn, rubric, editBankQuestions } = opts;
  if (drawn.length === 0) return;
  const results = await Promise.allSettled(
    banks.map((bank) => {
      const bankKey = `${uid}|${bank.id}`;
      const save = (bankQueues.get(bankKey) ?? Promise.resolve()).then(() =>
        saveToBank(bankKey, bank, drawn, rubric, editBankQuestions)
      );
      const settled = save.catch(() => undefined);
      bankQueues.set(bankKey, settled);
      void settled.then(() => {
        if (bankQueues.get(bankKey) === settled) bankQueues.delete(bankKey);
      });
      return save;
    })
  );
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}
