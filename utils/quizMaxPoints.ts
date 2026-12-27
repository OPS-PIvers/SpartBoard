import type {
  QuizQuestion,
  QuizSessionBankSlot,
  QuizSessionSection,
} from '@/types';
import {
  notScoredSectionsOf,
  sectionAwareMaxPoints,
} from '@/utils/quizSections';

export function quizMaxPoints(
  questions: QuizQuestion[],
  sections?: readonly QuizSessionSection[],
  bankSlots?: QuizMaxPointsSlots
): number {
  const total = sectionAwareMaxPoints(
    countedQuestions(dedupeQuestionsById(questions), bankSlots),
    sections
  );
  if (total > 0) return total;
  return notScoredSectionsOf(sections).length > 0 ? 0 : 100;
}

function countedQuestions(
  questions: QuizQuestion[],
  bankSlots: QuizMaxPointsSlots | undefined
): { id: string; points?: number }[] {
  if (!bankSlots?.length) return questions;
  const present = new Set(questions.map((q) => q.id));
  const poolIds = new Set<string>();
  const drawn: { id: string; points?: number }[] = [];
  for (const slot of bankSlots) {
    const pool = slot.poolQuestionIds.filter((id) => present.has(id));
    for (const id of pool) poolIds.add(id);
    const count = Math.max(0, Math.min(slot.count, pool.length));
    for (const id of pool.slice(0, count))
      drawn.push({ id, points: slot.points });
  }
  return [...questions.filter((q) => !poolIds.has(q.id)), ...drawn];
}

type QuizMaxPointsSlots = readonly Pick<
  QuizSessionBankSlot,
  'count' | 'points' | 'poolQuestionIds'
>[];

export function dedupeQuestionsById(questions: QuizQuestion[]): QuizQuestion[] {
  const seen = new Set<string>();
  const out: QuizQuestion[] = [];
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
  }
  return out;
}
