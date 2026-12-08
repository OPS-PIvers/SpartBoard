import type { QuizConfig } from '@/types';

/** Stored configs may still hold the retired 'editor' view; it opens the manager. */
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
