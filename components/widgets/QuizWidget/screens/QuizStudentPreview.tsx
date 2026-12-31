import React, { Suspense } from 'react';
import { QUIZ_TIME_LIMIT_FEATURE } from '@/utils/quizTimeLimit';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';
import { lazyNamed } from '@/utils/lazyNamed';

const QuizStudentView = lazyNamed(
  () => import('@/components/quiz/QuizStudentView'),
  'QuizStudentView'
);

export const QuizStudentPreview: React.FC<{
  controller: QuizWidgetController;
}> = ({ controller }) => {
  const { canAccessFeature } = controller;
  const { studentView, setStudentView } = controller.studentPreview;
  return studentView ? (
    <Suspense fallback={null}>
      <QuizStudentView
        {...('assigned' in studentView
          ? { assigned: studentView.assigned }
          : {
              quiz: studentView.quiz,
              behavior: studentView.behavior,
              timeLimitOn: canAccessFeature(QUIZ_TIME_LIMIT_FEATURE),
              readAloudOn: canAccessFeature('quiz-read-aloud'),
              stimulusQuotesOn: canAccessFeature('quiz-stimulus-quotes'),
              passageToolsOn: canAccessFeature('quiz-passage-tools'),
            })}
        tabAwayTimerOn={canAccessFeature('tab-away-timer')}
        versions={studentView.versions}
        initialVersionId={studentView.initialVersionId}
        levelsOn
        onExit={() => setStudentView(null)}
      />
    </Suspense>
  ) : null;
};
