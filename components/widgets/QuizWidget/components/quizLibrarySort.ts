import type { QuestionBankMetadata, QuizMetadata } from '@/types';

export const SORT_COMPARATORS: Record<
  string,
  (
    a: QuizMetadata | QuestionBankMetadata,
    b: QuizMetadata | QuestionBankMetadata,
    dir: 'asc' | 'desc'
  ) => number
> = {
  manual: (a, b) => (a.order ?? 0) - (b.order ?? 0),
  updated: (a, b, dir) => {
    const av = a.updatedAt || a.createdAt;
    const bv = b.updatedAt || b.createdAt;
    return dir === 'asc' ? av - bv : bv - av;
  },
  created: (a, b, dir) => {
    return dir === 'asc'
      ? a.createdAt - b.createdAt
      : b.createdAt - a.createdAt;
  },
  title: (a, b, dir) => {
    const cmp = a.title.localeCompare(b.title);
    return dir === 'asc' ? cmp : -cmp;
  },
  questions: (a, b, dir) => {
    return dir === 'asc'
      ? a.questionCount - b.questionCount
      : b.questionCount - a.questionCount;
  },
};
