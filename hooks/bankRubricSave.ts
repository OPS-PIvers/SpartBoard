import type { QuizQuestion, Rubric } from '@/types';
import {
  applyRubricEditToBank,
  type DrawnRubricQuestion,
} from '@/utils/bankRubricEdit';
import { sameRubricContent } from '@/utils/rubricPoints';

export type EditBankQuestions = (
  bankId: string,
  edit: (questions: QuizQuestion[]) => QuizQuestion[] | null
) => Promise<void>;

export interface RubricEditSource {
  quizId: string;
  assignmentId?: string;
}

interface LastRubricEdit {
  assignmentId?: string;
  edited: Rubric;
  replaced: Rubric[];
}

const lastEdits = new Map<string, LastRubricEdit>();
const unfinishedBanks = new Set<string>();
const bankQueues = new Map<string, Promise<void>>();

const addRubrics = (known: Rubric[], more: Rubric[]): Rubric[] =>
  more.reduce(
    (all, r) => (all.some((k) => sameRubricContent(k, r)) ? all : [...all, r]),
    known
  );

const replacedBefore = (
  last: LastRubricEdit | undefined,
  assignmentId: string | undefined,
  shown: Rubric[]
): Rubric[] =>
  last &&
  (last.assignmentId === assignmentId ||
    shown.some((r) => sameRubricContent(r, last.edited)))
    ? last.replaced
    : [];

async function saveToBank(
  bankKey: string,
  source: RubricEditSource,
  bankId: string,
  drawn: readonly DrawnRubricQuestion[],
  rubric: Rubric,
  editBankQuestions: EditBankQuestions
): Promise<void> {
  const keyOf = (questionId: string) =>
    [bankKey, source.quizId, questionId, rubric.id].join('|');
  const known = drawn.map((d) => ({
    ...d,
    replaced: addRubrics(
      replacedBefore(
        lastEdits.get(keyOf(d.id)),
        source.assignmentId,
        d.replaced
      ),
      d.replaced
    ),
  }));
  const remember = (questionId: string, replaced: Rubric[]) =>
    lastEdits.set(keyOf(questionId), {
      assignmentId: source.assignmentId,
      edited: rubric,
      replaced,
    });
  let kept = new Set<string>();
  try {
    await editBankQuestions(bankId, (questions) => {
      const edit = applyRubricEditToBank(questions, known, rubric);
      kept = new Set(edit.keptIds);
      return edit.changed || unfinishedBanks.has(bankKey)
        ? edit.questions
        : null;
    });
  } catch (err) {
    unfinishedBanks.add(bankKey);
    for (const d of known) remember(d.id, addRubrics(d.replaced, [rubric]));
    throw err;
  }
  unfinishedBanks.delete(bankKey);
  for (const d of known) remember(d.id, kept.has(d.id) ? d.replaced : [rubric]);
}

export async function saveRubricToBanks(opts: {
  uid: string;
  source: RubricEditSource;
  bankIds: readonly string[];
  drawn: readonly DrawnRubricQuestion[];
  rubric: Rubric;
  editBankQuestions: EditBankQuestions;
}): Promise<void> {
  const { uid, source, bankIds, drawn, rubric, editBankQuestions } = opts;
  if (drawn.length === 0) return;
  const results = await Promise.allSettled(
    bankIds.map((bankId) => {
      const bankKey = `${uid}|${bankId}`;
      const save = (bankQueues.get(bankKey) ?? Promise.resolve()).then(() =>
        saveToBank(bankKey, source, bankId, drawn, rubric, editBankQuestions)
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
