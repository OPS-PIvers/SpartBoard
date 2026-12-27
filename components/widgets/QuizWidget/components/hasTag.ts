import type { QuestionTargetTag, QuizQuestion } from '@/types';

export const hasTag = (q: QuizQuestion, tag: QuestionTargetTag): boolean =>
  (q.targets ?? []).some((t) => t.id === tag.id && t.kind === tag.kind);
