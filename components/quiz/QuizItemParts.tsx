import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { MathText } from '@/components/common/MathText';
import { tourAttr } from '@/config/tourAnchors';
import { isFreeResponseType, type QuizPublicQuestion } from '@/types';
import { formatAnswerForDisplay } from '@/utils/quizAnswerDisplay';
import { publicImageOnlyPictures } from '@/utils/quizAnswerImages';
import { applyLocalizedStrings } from '@/utils/quizLocalizedDisplay';
import { toDisplayAnswer } from '@/utils/quizLocalizedAnswer';
import { serveLocalizedQuestion } from '@/utils/quizOverrideServing';
import { hasAnswerContent } from '@/utils/quizReviewStep';
import { htmlToPlainText } from '@/utils/writtenAnnotations';
import { AnswerPictureText } from './AnswerPictureText';

export const PartLabel: React.FC<{
  letter: string | undefined;
  className?: string;
}> = ({ letter, className = '' }) => {
  const { t } = useTranslation();
  return letter ? (
    <span className={`whitespace-nowrap font-bold text-slate-800 ${className}`}>
      {t('quizItemParts.label', 'Part {{letter}}', { letter })}
    </span>
  ) : null;
};

export const PartAReference: React.FC<{
  question: QuizPublicQuestion | undefined;
  answer: string;
  recorded?: boolean;
  locale?: string;
  onBack?: () => void;
  cqScaled?: boolean;
  className?: string;
}> = ({
  question,
  answer,
  recorded = false,
  locale,
  onBack,
  cqScaled = false,
  className = '',
}) => {
  const { t } = useTranslation();
  if (!question) return null;
  const strings = serveLocalizedQuestion(question, locale);
  const shown = applyLocalizedStrings(question, strings);
  const plain = isFreeResponseType(question.type)
    ? htmlToPlainText(answer)
    : formatAnswerForDisplay(
        toDisplayAnswer(question, strings ? locale : undefined, answer),
        question.type
      );
  const answered = hasAnswerContent(
    question.type,
    isFreeResponseType(question.type) ? plain : answer
  );
  return (
    <section
      data-testid="part-a-reference"
      aria-label={t('quizItemParts.label', 'Part {{letter}}', { letter: 'A' })}
      className={`rounded-xl border border-slate-200 bg-white text-slate-700 ${cqScaled ? '' : 'p-4 text-sm'} ${className}`}
      style={
        cqScaled
          ? {
              padding: 'min(12px, 3cqmin)',
              fontSize:
                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-3">
        <PartLabel letter="A" />
        {onBack && (
          <Button
            type="button"
            variant="quiet"
            size="sm"
            textCase="sentence"
            icon={<ArrowLeft className="h-4 w-4" aria-hidden />}
            onClick={onBack}
            className="touch-target-expand -my-1 -mr-2 whitespace-nowrap"
            {...tourAttr('student.quiz.back-to-part-a')}
          >
            {t('quizItemParts.backToA', 'Back to Part A')}
          </Button>
        )}
      </div>
      <p className="mt-1 line-clamp-4 whitespace-pre-line wrap-break-word">
        <MathText
          text={
            shown.text.trim()
              ? shown.text
              : t('quizQuestionAudio.label', 'Audio question')
          }
          format
        />
      </p>
      <p className="mt-2 line-clamp-4 wrap-break-word">
        <span className="font-semibold">
          {t('quizItemParts.yourAnswer', 'Your answer:')}
        </span>{' '}
        {answered ? (
          <AnswerPictureText
            text={plain}
            pictures={publicImageOnlyPictures(question)}
          />
        ) : recorded ? (
          t('quizReview.answered', 'Answered')
        ) : (
          t('quizReview.unanswered', 'Not answered')
        )}
      </p>
    </section>
  );
};

export const SelectHint: React.FC<{
  id?: string;
  limit: number | null;
  full: boolean;
  className?: string;
}> = ({ id, limit, full, className = '' }) => {
  const { t } = useTranslation();
  return (
    <div className={className || 'text-sm font-semibold text-slate-500'}>
      <p id={id}>
        {limit === null
          ? t('quizStudent.answer.chooseAll')
          : t('quizItemParts.selectN', 'Select {{n}}', { n: limit })}
      </p>
      <p role="status" className="text-slate-700">
        {full && limit !== null
          ? t(
              'quizItemParts.selectFull',
              'You already selected {{n}}. Unselect one to change your answer.',
              { n: limit }
            )
          : ''}
      </p>
    </div>
  );
};

export const PartGateLine: React.FC<{
  show: boolean;
  letter?: string;
  className?: string;
}> = ({ show, letter = 'B', className = 'text-xs text-slate-600' }) => {
  const { t } = useTranslation();
  return show ? (
    <p className={className}>
      {t(
        'quizItemParts.gateNote',
        'Part A must be correct in order to earn credit for Part {{letter}}.',
        { letter }
      )}
    </p>
  ) : null;
};
