import type { QuizBankSlot, QuizData, QuizQuestion, Rubric } from '@/types';
import {
  applyRubricEdit,
  rubricTotalPoints,
  sameRubric,
  sameRubricContent,
} from '@/utils/rubricPoints';
import { randomBankSlots } from '@/utils/questionBanks';

export interface SlotBank {
  id: string;
  slotPoints: number[];
}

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

export function writableSlotBanks(
  library: Pick<QuizData, 'bankSlots'>,
  ownBanks: readonly { id: string; sync?: { groupId: string } }[],
  uid: string
): SlotBank[] {
  const bankIdOf = (slot: QuizBankSlot): string | undefined => {
    if (slot.districtItemId) return undefined;
    if (slot.syncOwnerUid && slot.syncOwnerUid !== uid) return undefined;
    return ownBanks.find(
      (b) =>
        b.id === slot.bankId ||
        (!!slot.syncGroupId && b.sync?.groupId === slot.syncGroupId)
    )?.id;
  };
  const pointsByBank = new Map<string, number[]>();
  for (const slot of randomBankSlots(library)) {
    const id = bankIdOf(slot);
    if (id)
      pointsByBank.set(id, [...(pointsByBank.get(id) ?? []), slot.points ?? 1]);
  }
  return [...pointsByBank].map(([id, slotPoints]) => ({ id, slotPoints }));
}

export function applyRubricEditToBank(
  bankQuestions: readonly QuizQuestion[],
  drawn: readonly DrawnRubricQuestion[],
  rubric: Rubric,
  slotPoints: readonly number[]
): { questions: QuizQuestion[]; changed: boolean; keptIds: string[] } {
  const drawnById = new Map(drawn.map((d) => [d.id, d]));
  const keptIds: string[] = [];
  const total = rubricTotalPoints(rubric);
  const slotsMatchTotal = slotPoints.every((points) => points === total);
  let changed = false;
  const questions = bankQuestions.map((q) => {
    const source = drawnById.get(q.id);
    if (!source || source.type !== q.type) return q;
    const current = rubricsMatching(q, rubric);
    if (current.every((r) => sameRubricContent(r, rubric))) return q;
    const known = [rubric, ...source.replaced];
    const edit = applyRubricEdit([q], rubric);
    if (
      edit.requiredTotal !== undefined ||
      (!slotsMatchTotal &&
        current.some((r) => rubricTotalPoints(r) !== total)) ||
      !current.every((r) => known.some((k) => sameRubricContent(r, k)))
    ) {
      keptIds.push(q.id);
      return q;
    }
    changed = true;
    return edit.questions[0];
  });
  return { questions, changed, keptIds };
}
