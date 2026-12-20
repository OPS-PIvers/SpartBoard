import { lazy } from 'react';

export const LazyQuizExportModal = lazy(() =>
  import('./QuizExportModal').then((m) => ({
    default: m.QuizExportModal,
  }))
);
