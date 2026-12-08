// A student's answer from their last attempt, hidden until they show it (flag previous-attempt-answers).
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Copy, History, X as XIcon } from 'lucide-react';
import { isFreeResponseType, type QuizPublicQuestion } from '@/types';
import type { PreviousAnswer } from '@/hooks/useMyPreviousAnswers';
import { toDisplayAnswer } from '@/utils/quizLocalizedAnswer';
import { formatAnswerForDisplay } from '@/utils/quizAnswerDisplay';
import { formatScorePoints } from '@/utils/quizResultsVisibility';
import { publicImageOnlyPictures } from '@/utils/quizAnswerImages';
import { sanitizeQuizResponse } from '@/utils/security';
import { tourAttr } from '@/config/tourAnchors';
import { AnnotatedResponseView } from '@/components/widgets/QuizWidget/components/AnnotatedResponseView';
import { RecapChoiceList } from './RecapChoiceList';
import { AnswerPictureText } from './AnswerPictureText';

export const PreviousAnswerPanel: React.FC<{
  /** The question as served, with English choices in the shown order. */
  question: QuizPublicQuestion;
  /** The same question in the student's language. */
  displayQuestion: QuizPublicQuestion;
  locale: string | undefined;
  previous: PreviousAnswer;
  /** The teacher turned on marks for previous answers. */
  showMarks: boolean;
  light: boolean;
  /** Shown in the same centered row as the button, like Raise hand. */
  beside?: React.ReactNode;
  /** The teacher lets students copy a typed last answer into the answer box. */
  onCopy?: (answer: string) => void;
}> = ({
  question,
  displayQuestion,
  locale,
  previous,
  showMarks,
  light,
  beside,
  onCopy,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const written = isFreeResponseType(question.type);
  const choice =
    (question.type === 'MC' || question.type === 'MA') &&
    (question.choices?.length ?? 0) > 0;
  const verdict = showMarks ? previous.isCorrect : undefined;
  const points =
    showMarks &&
    !choice &&
    typeof previous.earnedPoints === 'number' &&
    typeof previous.possiblePoints === 'number' &&
    previous.possiblePoints > 0
      ? { earned: previous.earnedPoints, possible: previous.possiblePoints }
      : null;
  // A written answer shows its score but is never marked wrong.
  const tone =
    written || verdict === undefined
      ? light
        ? 'text-slate-800'
        : 'text-slate-100'
      : verdict
        ? light
          ? 'text-emerald-700'
          : 'text-emerald-300'
        : light
          ? 'text-red-600'
          : 'text-red-300';
  const muted = light ? 'text-slate-500' : 'text-slate-300';
  const pictures = publicImageOnlyPictures(question);

  return (
    <div className="mt-6 flex flex-col items-center">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          {...tourAttr('student.quiz.previous-answer')}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={`inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 font-bold transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 ${
            light
              ? 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-800 focus-visible:outline-brand-blue-primary'
              : 'border-white/15 text-slate-200 hover:bg-white/10 focus-visible:outline-sky-300'
          }`}
        >
          <History className="h-4 w-4" aria-hidden />
          {open
            ? t('quizPreviousAnswers.hide', 'Hide past attempts')
            : t('quizPreviousAnswers.show', 'Show past attempts')}
        </button>
        {beside}
      </div>
      {open && (
        <div
          className={`mt-3 w-full space-y-2 rounded-xl border p-3 ${
            light
              ? 'border-slate-200 bg-slate-50'
              : 'border-slate-700 bg-slate-800/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs font-bold ${muted}`}>
              {t('quizPreviousAnswers.heading', 'Your last answer')}
            </span>
            {points && (
              <span className={`font-mono text-xs font-bold ${tone}`}>
                {formatScorePoints(points.earned)} /{' '}
                {formatScorePoints(points.possible)}
              </span>
            )}
          </div>
          {choice ? (
            <RecapChoiceList
              question={displayQuestion}
              canonicalChoices={question.choices ?? []}
              studentAnswer={previous.answer}
              verdict={verdict}
              correctAnswer={undefined}
              rightPicks={showMarks ? previous.rightPicks : undefined}
              pictures={pictures}
              light={light}
            />
          ) : written ? (
            previous.answer ? (
              <AnnotatedResponseView
                mode="read"
                snapshot={sanitizeQuizResponse(previous.answer)}
                annotations={[]}
                light={light}
              />
            ) : (
              <p className={`text-xs ${muted}`}>
                {t('quizStudent.results.noResponse')}
              </p>
            )
          ) : (
            <p
              className={`flex items-start gap-1.5 text-sm font-semibold wrap-break-word ${tone}`}
            >
              {verdict === true && !written && (
                <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              )}
              {verdict === false && !written && (
                <XIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              )}
              <span className="min-w-0">
                {previous.answer ? (
                  <AnswerPictureText
                    text={formatAnswerForDisplay(
                      toDisplayAnswer(question, locale, previous.answer),
                      question.type
                    )}
                    pictures={pictures}
                  />
                ) : (
                  t('quizStudent.results.noResponse')
                )}
              </span>
            </p>
          )}
          {onCopy && previous.answer && (
            <button
              type="button"
              {...tourAttr('student.quiz.previous-answer-copy')}
              onClick={() => onCopy(previous.answer)}
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 text-sm font-bold transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-offset-2 ${
                light
                  ? 'border-slate-200 bg-white text-brand-blue-primary hover:border-brand-blue-primary focus-visible:outline-brand-blue-primary'
                  : 'border-white/15 text-sky-200 hover:bg-white/10 focus-visible:outline-sky-300'
              }`}
            >
              <Copy className="h-4 w-4" aria-hidden />
              {t('quizPreviousAnswers.copy', 'Copy to my answer')}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
