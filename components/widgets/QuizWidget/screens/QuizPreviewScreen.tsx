import React from 'react';
import { QuizPreview } from '../components/QuizPreview';
import type { QuizData } from '@/types';
import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizPreviewScreen: React.FC<{
  controller: QuizWidgetController;
  quiz: QuizData;
}> = ({ controller, quiz }) => {
  const { canAccessFeature, backToLibrary } = controller;

  return (
    <QuizPreview
      quiz={quiz}
      onBack={backToLibrary}
      passageToolsOn={canAccessFeature('quiz-passage-tools')}
      stimulusQuotesOn={canAccessFeature('quiz-stimulus-quotes')}
    />
  );
};
