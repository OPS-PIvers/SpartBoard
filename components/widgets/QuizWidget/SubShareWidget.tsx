import React, { useMemo } from 'react';
import { BookOpen, Lock } from 'lucide-react';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { SubLaunchPanel } from '@/components/subs/SubLaunchPanel';
import { useShareKey } from '@/hooks/useShareContent';
import { exampleServedQuestions } from '@/utils/quizBankDraw';
import { QuizPreview } from './components/QuizPreview';
import type { QuizConfig, SubShareQuizPayload, WidgetData } from '@/types';

export const SubShareQuizWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const config = widget.config as QuizConfig;
  const { status, payload } = useShareKey<SubShareQuizPayload>(
    'quiz',
    config.selectedQuizId
  );

  const previewQuiz = useMemo(
    () =>
      payload && {
        ...payload.quiz,
        questions: exampleServedQuestions(
          payload.quiz.questions,
          payload.quiz.sessionBankSlots ?? []
        ),
      },
    [payload]
  );

  if (status === 'ready' && previewQuiz) {
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1">
          <QuizPreview quiz={previewQuiz} />
        </div>
        <SubLaunchPanel
          kind="quiz"
          widgetId={widget.id}
          itemId={config.selectedQuizId}
          label="quiz"
        />
      </div>
    );
  }
  const title = config.selectedQuizTitle ?? 'This quiz';
  if (status === 'denied') {
    return (
      <ScaledEmptyState
        icon={Lock}
        title="Not shared with you"
        subtitle={`${title} is only for the substitutes your teacher named on the share.`}
      />
    );
  }
  if (status === 'loading') {
    return (
      <ScaledEmptyState
        icon={BookOpen}
        title="Loading the quiz"
        subtitle="Reading the copy your teacher shared."
      />
    );
  }
  return (
    <ScaledEmptyState
      icon={BookOpen}
      title="No quiz"
      subtitle={`${title} did not come along with the share.`}
    />
  );
};
