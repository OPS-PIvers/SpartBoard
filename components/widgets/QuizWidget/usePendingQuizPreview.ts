import { useEffect, useRef } from 'react';
import { useDashboardActions } from '@/context/dashboardCanvasStore';

interface Options<M extends { id: string }, D> {
  widgetId: string;
  pendingId: string | null | undefined;
  quizzesLoading: boolean;
  quizzes: M[];
  loadQuiz: (meta: M) => Promise<D | null>;
  showQuiz: (data: D) => Promise<void>;
}

/** Opens one quiz in Preview when a To-Dos or Text link put its id on the widget. */
export function usePendingQuizPreview<M extends { id: string }, D>({
  widgetId,
  pendingId,
  quizzesLoading,
  quizzes,
  loadQuiz,
  showQuiz,
}: Options<M, D>): void {
  const { updateWidget, addToast } = useDashboardActions();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingId || quizzesLoading || handled.current === pendingId) return;
    handled.current = pendingId;
    updateWidget(widgetId, { config: { pendingPreviewQuizId: null } });
    const meta = quizzes.find((q) => q.id === pendingId);
    if (!meta) {
      addToast('This quiz is no longer in your library.', 'error');
      return;
    }
    void loadQuiz(meta).then(async (data) => {
      if (!data) return;
      await showQuiz(data);
      updateWidget(widgetId, { config: { view: 'preview' } });
    });
  }, [
    widgetId,
    pendingId,
    quizzesLoading,
    quizzes,
    loadQuiz,
    showQuiz,
    updateWidget,
    addToast,
  ]);
}
