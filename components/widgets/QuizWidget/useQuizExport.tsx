// Quiz card menu Export: the menu row, loading the quiz and its dialog, kept out of Widget.tsx and QuizManager.tsx.
import React, { useState } from 'react';
import { Download } from 'lucide-react';
import type { LibraryMenuAction } from '@/components/common/library/types';
import { tourTypeAttr } from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import type { QuizData, QuizMetadata } from '@/types';
import { QuizExportModal } from './components/QuizExportModal';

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
  onExport: ((meta: QuizMetadata) => Promise<void>) | undefined;
  dialog: React.ReactNode;
} {
  const { canAccessFeature } = useAuth();
  const { addToast } = useDashboard();
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  return {
    onExport: canAccessFeature('quiz-export')
      ? async (meta) => {
          const data = await loadQuiz(meta);
          if (data) setQuiz(data);
        }
      : undefined,
    dialog: quiz && (
      <QuizExportModal
        quiz={quiz}
        onClose={() => setQuiz(null)}
        onError={(message) => addToast(message, 'error')}
      />
    ),
  };
}
