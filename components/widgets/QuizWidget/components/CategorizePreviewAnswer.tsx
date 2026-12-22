import React, { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { CategorizeResponseInput } from '@/components/quiz/CategorizeResponseInput';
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
        <button
          type="button"
          onClick={onReveal}
          {...tourTypeAttr('quiz-library.preview-reveal-sequence', 'quiz')}
          className="flex items-center gap-2 self-start text-sm font-bold text-brand-blue-primary hover:underline"
        >
          <Eye className="h-4 w-4" />
          Reveal answer
        </button>
      )}
    </div>
  );
};
