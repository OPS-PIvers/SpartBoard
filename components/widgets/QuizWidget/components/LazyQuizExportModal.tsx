import { lazyNamed } from '@/utils/lazyNamed';

export const LazyQuizExportModal = lazyNamed(
  () => import('./QuizExportModal'),
  'QuizExportModal'
);
