import type { QuizBankSlot, QuizData, QuizQuestion, Rubric } from '@/types';
import {
  applyRubricEdit,
  rubricTotalPoints,
  sameRubric,
  sameRubricContent,
} from '@/utils/rubricPoints';
import { randomBankSlots } from '@/utils/questionBanks';

export interface DrawnRubricQuestion {
  id: string;
  type: QuizQuestion['type'];
  replaced: Rubric[];
}

const rubricsMatching = (q: QuizQuestion, rubric: Rubric): Rubric[] =>
  [
    q.rubricSnapshot,
    q.modifiedRubricSnapshot,
    q.modifiedLevel2?.rubricSnapshot,
  ].filter((r): r is Rubric => !!r && sameRubric(r, rubric));

export function drawnQuestionsWithRubric(
  shown: Pick<QuizData, 'questions'>,
  library: Pick<QuizData, 'questions'>,
  rubric: Rubric
): DrawnRubricQuestion[] {
  const fixedIds = new Set(library.questions.map((q) => q.id));
  return shown.questions.flatMap((q) => {
    const replaced = rubricsMatching(q, rubric);
    return fixedIds.has(q.id) || replaced.length === 0
      ? []
      : [{ id: q.id, type: q.type, replaced }];
  });
}

export function writableSlotBankIds(
  library: Pick<QuizData, 'bankSlots'>,
  ownBanks: readonly { id: string; sync?: { groupId: string } }[],
  uid: string
): string[] {
  const bankIdOf = (slot: QuizBankSlot): string | undefined => {
    if (slot.districtItemId) return undefined;
    if (slot.syncOwnerUid && slot.syncOwnerUid !== uid) return undefined;
    if (!slot.syncGroupId) return slot.bankId;
    const own = ownBanks.find(
      (b) => b.id === slot.bankId || b.sync?.groupId === slot.syncGroupId
    );
    return own?.id ?? (slot.syncOwnerUid === uid ? slot.bankId : undefined);
  };
  return [
    ...new Set(
      randomBankSlots(library)
        .map(bankIdOf)
        .filter((id): id is string => !!id)
    ),
  ];
}

export function applyRubricEditToBank(
  bankQuestions: readonly QuizQuestion[],
  drawn: readonly DrawnRubricQuestion[],
  rubric: Rubric
): { questions: QuizQuestion[]; changed: boolean; keptIds: string[] } {
  const drawnById = new Map(drawn.map((d) => [d.id, d]));
  const keptIds: string[] = [];
  const total = rubricTotalPoints(rubric);
  let changed = false;
  const questions = bankQuestions.map((q) => {
    const source = drawnById.get(q.id);
    if (!source || source.type !== q.type) return q;
    const current = rubricsMatching(q, rubric);
    if (current.every((r) => sameRubricContent(r, rubric))) return q;
    const known = [rubric, ...source.replaced];
    if (
      current.some((r) => rubricTotalPoints(r) !== total) ||
      !current.every((r) => known.some((k) => sameRubricContent(r, k)))
    ) {
      keptIds.push(q.id);
      return q;
    }
    changed = true;
    return applyRubricEdit([q], rubric).questions[0];
  });
  return { questions, changed, keptIds };
}
