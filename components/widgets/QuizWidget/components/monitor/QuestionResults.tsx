import { isTeacherScored } from '@/utils/quizTeacherScored';
import { sectionOfQuestion } from '@/utils/quizSections';
import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import { resolveStimuli } from '@/utils/quizStimuli';
import { questionForResponse } from '@/utils/quizCalcResponse';
import { isCalcQuestion } from '@/functions/src/shared/quizCalculated';
import React from 'react';
import { promptLabel } from '@/utils/quizPromptText';
import { MathText } from '@/components/common/MathText';
import { ChevronRight, Lock } from 'lucide-react';
import { tourFieldAttr, type TourAnchorAttrs } from '@/config/tourAnchors';
import { QuizSession, QuizData, QuizResponse, QuizQuestion } from '@/types';
import { gradeAnswer } from '@/hooks/useQuizSession';
import { countBlankZeros } from '@/utils/quizQuestionStats';
import { unshownQuestionIds } from '@/utils/quizShownQuestions';
import { questionPartLabels, questionRef } from '@/utils/quizPartGroups';
import {
  fibAcceptedAnswers,
  servedLocaleForResponse,
  type FibGradingContext,
} from '@/utils/quizFibAnswers';
import { buildDistribution } from '@/utils/answerDistribution';
import { imageOnlyPictures } from '@/utils/quizAnswerImages';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import {
  AnswerDistributionBars,
  type DistributionBarRow,
} from '@/components/common/AnswerDistributionBars';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface ResultItem {
  id: string;
  label: string;
  text: string;
  answered: number;
  detail?: string;
}

export const ItemResultsList: React.FC<{
  items: ResultItem[];
  onOpen: (index: number) => void;
  anchor?: (id: string) => TourAnchorAttrs;
  wrapText?: boolean;
}> = ({
  items,
  onOpen,
  wrapText = false,
  anchor = (id) => tourFieldAttr('quiz-monitor.question-result', 'quiz', id),
}) => (
  <div className="flex flex-col" style={{ gap: 'min(6px, 1.5cqmin)' }}>
    {items.map((item, i) => (
      <button
        key={item.id}
        onClick={() => onOpen(i)}
        {...anchor(item.id)}
        className="flex items-center justify-between bg-white border border-brand-gray-lighter rounded-lg hover:border-brand-blue-light transition-colors text-left"
        style={{
          padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          gap: 'min(8px, 2cqmin)',
        }}
      >
        <div className="min-w-0">
          <SectionLabel
            as="p"
            size="inherit"
            weight="semibold"
            tracking="wider"
            tone="brand"
            space="none"
            className="font-sans"
            style={{
              fontSize:
                'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {item.label}
          </SectionLabel>
          <p
            className={`font-sans text-brand-gray-dark ${wrapText ? 'wrap-break-word' : 'truncate'}`}
            style={{
              fontSize:
                'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            <MathText text={item.text} format />
          </p>
        </div>
        <div
          className="flex items-center shrink-0"
          style={{ gap: 'min(6px, 1.5cqmin)' }}
        >
          <span
            className="text-brand-gray-primary tabular-nums"
            style={{
              fontSize:
                'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {item.detail ?? `${item.answered} answered`}
          </span>
          <ChevronRight
            className="text-brand-gray-light"
            aria-hidden
            style={{
              width: 'min(14px, 4.5cqmin)',
              height: 'min(14px, 4.5cqmin)',
            }}
          />
        </div>
      </button>
    ))}
  </div>
);

interface QuestionResultsProps {
  quizData: QuizData;
  responses: QuizResponse[];
  onOpenQuestion: (index: number) => void;
}

export const QuestionResults: React.FC<QuestionResultsProps> = ({
  quizData,
  responses,
  onOpenQuestion,
}) => {
  const parts = questionPartLabels(quizData.questions);
  return (
    <ItemResultsList
      items={quizData.questions.map((q, i) => ({
        id: q.id,
        label: questionRef(i + 1, parts.get(q.id)),
        text: promptLabel(q),
        answered: responses.filter((r) =>
          r.answers.some((a) => a.questionId === q.id && !a.unresponded)
        ).length,
        ...(isTeacherScored(q) ? { detail: 'You score this one' } : {}),
      }))}
      onOpen={onOpenQuestion}
    />
  );
};

export const ItemDetailView: React.FC<{
  heading: string;
  text: string;
  totalAnswered: number;
  scoredTotal?: number;
  rows: readonly DistributionBarRow[];
  live: boolean;
  notScored?: boolean;
  noCount?: boolean;
  noDistribution?: React.ReactNode;
  renderLabel?: (label: string) => React.ReactNode;
  correctLabel?: string;
}> = ({
  heading,
  text,
  totalAnswered,
  scoredTotal = totalAnswered,
  rows,
  live,
  notScored = false,
  noCount = false,
  noDistribution,
  renderLabel,
  correctLabel,
}) => (
  <div className="flex flex-col" style={{ gap: 'min(10px, 2.5cqmin)' }}>
    <div>
      <SectionLabel
        as="p"
        size="inherit"
        weight="semibold"
        tracking="wider"
        tone="brand"
        space="none"
        className="font-sans"
        style={{
          fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {heading}
        {!noCount && ` · ${totalAnswered} answered`}
      </SectionLabel>
      <p
        className="font-sans font-semibold text-brand-blue-dark"
        style={{
          fontSize: 'calc(min(15px, 5.5cqmin) * var(--widget-text-scale, 1))',
          lineHeight: 1.3,
        }}
      >
        <MathText text={text} format />
      </p>
    </div>

    {noDistribution ??
      (rows.length > 0 ? (
        <AnswerDistributionBars
          rows={rows}
          total={scoredTotal}
          showCorrect={!live && !notScored}
          renderLabel={renderLabel}
          correctLabel={correctLabel}
        />
      ) : (
        <p
          className="text-brand-gray-primary"
          style={{
            fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          No answers yet.
        </p>
      ))}

    {live && !notScored && (
      <p
        className="inline-flex items-center text-brand-gray-primary"
        style={{
          gap: 'min(4px, 1cqmin)',
          fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <Lock
          aria-hidden
          style={{ width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' }}
        />
        Correct answers appear in results after the session ends.
      </p>
    )}
  </div>
);

interface QuestionDetailProps {
  session: QuizSession;
  question: QuizQuestion;
  index: number;
  partLabel?: string;
  responses: QuizResponse[];
  fibGrading?: FibGradingContext | null;
}

export const QuestionDetail: React.FC<QuestionDetailProps> = ({
  session,
  question,
  index,
  partLabel,
  responses,
  fibGrading,
}) => {
  const live = session.status !== 'ended';
  const teacherScored = isTeacherScored(question);
  const notScored =
    sectionOfQuestion(session.sections, question.id)?.notScored === true;
  const localesByAnswer = new Map<string, Set<string>>();
  for (const r of responses) {
    const ans = r.answers.find((a) => a.questionId === question.id);
    const locale = servedLocaleForResponse(r, fibGrading);
    if (!ans || !locale) continue;
    const set = localesByAnswer.get(ans.answer) ?? new Set<string>();
    set.add(locale);
    localesByAnswer.set(ans.answer, set);
  }
  const answeredResponses = responses.map((r) => ({
    ...r,
    answers: r.answers.filter((a) => !a.unresponded),
  }));
  const { totalAnswered, rows } = buildDistribution(
    question,
    answeredResponses,
    (q, a) => {
      const grades = [undefined, ...(localesByAnswer.get(a) ?? [])].map(
        (locale) =>
          gradeAnswer(
            questionForResponse(q, undefined, fibGrading),
            a,
            undefined,
            fibAcceptedAnswers(
              fibGrading?.answers,
              q.id,
              locale,
              fibGrading?.lenientLocales
            )
          )
      );
      return grades.find((g) => g.isCorrect) ?? grades[0];
    },
    isCalcQuestion(question)
      ? (r, a) =>
          gradeAnswer(questionForResponse(question, r, fibGrading), a).isCorrect
      : undefined
  );
  const blanks = countBlankZeros(
    question,
    responses,
    unshownQuestionIds(session, responses)
  );
  const shownRows =
    blanks > 0
      ? [
          ...rows,
          {
            key: 'no-answer',
            label: 'No answer',
            count: blanks,
            isCorrect: false,
            muted: true,
          },
        ]
      : rows;
  const pictures = imageOnlyPictures(question);
  const hasDistribution =
    question.type === 'MC' ||
    question.type === 'MA' ||
    question.type === 'FIB' ||
    rows.length > 0;

  return (
    <>
      <PassageExcerpt
        passageRef={question.passageRef}
        stimuli={resolveStimuli(question.stimulusIds, session.stimuli)}
        cqScaled
      />
      <ItemDetailView
        heading={
          partLabel
            ? `Question ${index + 1} ${partLabel}`
            : `Question ${index + 1}`
        }
        text={promptLabel(question)}
        totalAnswered={totalAnswered}
        scoredTotal={totalAnswered + blanks}
        rows={shownRows}
        live={live && !teacherScored}
        notScored={notScored}
        noCount={teacherScored}
        renderLabel={
          pictures.size > 0
            ? (label) => (
                <AnswerPictureText
                  text={label}
                  pictures={pictures}
                  showLabel
                  size="min(32px, 8cqmin)"
                />
              )
            : undefined
        }
        noDistribution={
          hasDistribution ? undefined : (
            <p
              className="text-brand-gray-primary"
              style={{
                fontSize:
                  'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {teacherScored
                ? 'You score this one in results.'
                : `${totalAnswered} response${totalAnswered === 1 ? '' : 's'}. ${notScored ? 'Read' : 'Grade'} them in results.`}
            </p>
          )
        }
      />
    </>
  );
};
