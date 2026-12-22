import React, { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { CategorizeResponseInput } from '@/components/quiz/CategorizeResponseInput';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { tourTypeAttr } from '@/config/tourAnchors';
import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import type { QuizQuestion } from '@/types';

export const CategorizePreviewAnswer: React.FC<{
  question: QuizQuestion;
  showAnswer: boolean;
  onReveal: () => void;
}> = ({ question, showAnswer, onReveal }) => {
  const publicQuestion = useMemo(() => toPublicQuestion(question), [question]);
  const [answer, setAnswer] = useState('');
  return (
    <div className="flex flex-col gap-3">
      <CategorizeResponseInput
        key={question.id}
        question={publicQuestion}
        savedAnswer={answer}
        onChange={setAnswer}
        light
        sideBank={false}
      />
      {!showAnswer && (
        <TextLinkButton
          onClick={onReveal}
          anchor={tourTypeAttr('quiz-library.preview-reveal-sequence', 'quiz')}
          tone="brand"
          size="sm"
          icon={Eye}
          underline
          className="self-start"
        >
          Reveal answer
        </TextLinkButton>
      )}
    </div>
  );
};
