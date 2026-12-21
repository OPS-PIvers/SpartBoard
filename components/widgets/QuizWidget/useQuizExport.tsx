import React, { Suspense, useState } from 'react';
import { Download } from 'lucide-react';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { useDashboard } from '@/context/useDashboard';
import type { QuizData, QuizMetadata } from '@/types';
import { LazyQuizExportModal } from './components/LazyQuizExportModal';

export const quizExportAction = (onClick: () => void): LibraryMenuAction => ({
  id: 'export',
  label: 'Export',
  icon: Download,
  onClick,
  anchor: tourTypeAttr('quiz-library.export', 'quiz'),
});

export function useQuizExport(
  loadQuiz: (meta: QuizMetadata) => Promise<QuizData | null>
): {
  onExport: (meta: QuizMetadata) => Promise<void>;
  dialog: React.ReactNode;
} {
  const { addToast } = useDashboard();
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  return {
    onExport: async (meta) => {
      const data = await loadQuiz(meta);
      if (data) setQuiz(data);
    },
    dialog: quiz && (
      <Suspense fallback={null}>
        <LazyQuizExportModal
          quiz={quiz}
          onClose={() => setQuiz(null)}
          onError={(message) => addToast(message, 'error')}
        />
      </Suspense>
    ),
  };
}
