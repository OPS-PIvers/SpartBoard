import { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { isFreeResponseType, type QuizConfig, type QuizData } from '@/types';

/** The monitor's Grade button: results open straight into the grader, and closing it returns to the monitor. */
export function useGradeFromMonitor(
  view: QuizConfig['view'],
  isReview: boolean,
  setView: (view: 'monitor' | 'results') => void
) {
  const { canAccessFeature } = useAuth();
  const [grading, setGrading] = useState(false);
  const [prevView, setPrevView] = useState(view);
  if (view !== prevView) {
    setPrevView(view);
    if (view !== 'results' && grading) setGrading(false);
  }
  return {
    results: {
      openGraderOnEnter: grading,
      onGraderClose: grading ? () => setView('monitor') : undefined,
    },
    monitor: (quiz: QuizData) => ({
      onGrade:
        !isReview &&
        (quiz.questions.some((q) => isFreeResponseType(q.type)) ||
          canAccessFeature('quiz-roster-grading'))
          ? () => {
              setGrading(true);
              setView('results');
            }
          : undefined,
    }),
  };
}
