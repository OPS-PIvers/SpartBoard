import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import type { QuizQuestion } from '@/types';
import type { ExtractedQuestion } from '../types';

export function structureFieldsFor(
  stimulusIds: ReadonlyMap<string, string>
): (read: ExtractedQuestion, built: QuizQuestion) => QuizQuestion {
  const groups = new Map<string, string>();
  const groupId = (group: string): string => {
    const known = groups.get(group) ?? crypto.randomUUID();
    groups.set(group, known);
    return known;
  };
  return (read, built) => {
    const ref = read.passageRef;
    const passage = ref ? stimulusIds.get(ref.textId) : undefined;
    const next: QuizQuestion = {
      ...built,
      ...(read.partGroup ? { partGroup: groupId(read.partGroup) } : {}),
      ...(read.needsPartA ? { needsPartA: true } : {}),
      ...(read.orderingCredit && built.type === 'Ordering'
        ? { allowPartialCredit: true, orderingCredit: read.orderingCredit }
        : {}),
      ...(read.selectCount && built.type === 'MA'
        ? { selectCount: read.selectCount }
        : {}),
      ...(read.teacherScored ? { teacherScored: true } : {}),
      ...(read.categories ? { categories: [...read.categories] } : {}),
      ...(ref && passage
        ? { passageRef: { stimulusId: passage, from: ref.from, to: ref.to } }
        : {}),
    };
    if (next.type !== 'Categorize') return next;
    const placed = parseCategorizeAnswer(next.correctAnswer).some(
      (p) => p.category
    );
    return {
      ...next,
      categories: categoriesOf(next),
      ...(placed ? {} : { needsKey: true }),
    };
  };
}
