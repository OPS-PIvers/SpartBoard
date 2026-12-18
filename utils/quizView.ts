import type { QuizConfig } from '@/types';

export function normalizeQuizView(raw: string | undefined): QuizConfig['view'] {
  switch (raw) {
    case 'import':
    case 'preview':
    case 'results':
    case 'monitor':
      return raw;
    default:
      return 'manager';
  }
}
