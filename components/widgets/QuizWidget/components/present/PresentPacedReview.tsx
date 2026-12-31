import React from 'react';
import { promptLabel } from '@/utils/quizPromptText';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { MathText } from '@/components/common/MathText';
import { PromptText } from '@/components/common/PromptText';
import { Check } from 'lucide-react';
import {
  QuizLeaderboardEntry,
  QuizQuestion,
  QuizResponse,
  QuizStimulus,
} from '@/types';
import { resolveStimuli } from '@/utils/quizStimuli';
import { PassageExcerpt } from '@/components/quiz/passage/PassageExcerpt';
import { gradeAnswer } from '@/hooks/useQuizSession';
import { buildDistribution } from '@/utils/answerDistribution';
import { isCalcQuestion } from '@/functions/src/shared/quizCalculated';
import { questionForResponse } from '@/utils/quizCalcResponse';
import { PresentStandings } from './PresentStandings';
import { PresentPodium } from './PresentPodium';
import { usePresentTheme } from './presentTheme';

interface PresentPacedReviewProps {
  question: QuizQuestion;
  stimuli?: QuizStimulus[];
  responses: QuizResponse[];
  revealed: boolean;
  standings: QuizLeaderboardEntry[];
  showNames: boolean;
  unit: 'pts' | '%';
  rankRows?: number;
  game?: boolean;
  previous?: QuizLeaderboardEntry[];
}

export const PresentPacedReview: React.FC<PresentPacedReviewProps> = ({
  question,
  stimuli,
  responses,
  revealed,
  standings,
  showNames,
  unit,
  rankRows,
  game = false,
  previous,
}) => {
  const t = usePresentTheme();
  const { totalAnswered, rows } = buildDistribution(
    question,
    responses,
    gradeAnswer,
    isCalcQuestion(question)
      ? (r, a) => gradeAnswer(questionForResponse(question, r), a).isCorrect
      : undefined
  );

  const questionAndBars = (
    <>
      <PassageExcerpt
        passageRef={question.passageRef}
        stimuli={resolveStimuli(question.stimulusIds, stimuli)}
        className="max-w-[70vw] max-h-[25vh] overflow-y-auto"
      />
      <p
        className={`font-sans font-semibold max-w-[80vw] leading-snug ${t.strong}`}
        style={{ fontSize: 'clamp(1.2rem, 3.2vw, 3rem)', textWrap: 'balance' }}
      >
        <PromptText text={promptLabel(question)} />
      </p>
      {question.promptAudio && (
        <QuestionAudioButton
          key={question.id}
          audio={question.promptAudio}
          light={t.strong !== 'text-white'}
        />
      )}
      <div
        className="w-full max-w-[70vw] flex flex-col"
        style={{ gap: '1.4vh' }}
      >
        {rows.map((row) => {
          const pct =
            totalAnswered > 0
              ? Math.round((row.count / totalAnswered) * 100)
              : 0;
          const correct = revealed && row.isCorrect;
          return (
            <div key={row.label}>
              <div
                className="flex items-center justify-between"
                style={{ gap: '2vw', marginBottom: '0.4vh' }}
              >
                <span
                  className={`font-sans inline-flex items-center truncate ${
                    correct ? t.correctText : t.strong
                  }`}
                  style={{
                    fontSize: 'clamp(1rem, 2.2vw, 2rem)',
                    gap: '0.8vw',
                  }}
                >
                  {correct && (
                    <Check
                      aria-label="Correct answer"
                      style={{ width: '2.2vw', height: '2.2vw' }}
                    />
                  )}
                  <MathText text={row.label} />
                </span>
                <span
                  className={`font-sans tabular-nums shrink-0 ${t.muted}`}
                  style={{ fontSize: 'clamp(0.9rem, 1.8vw, 1.6rem)' }}
                >
                  {row.count}
                </span>
              </div>
              <div
                className={`rounded-full overflow-hidden ${t.track}`}
                style={{ height: '1.6vh' }}
              >
                <div
                  className={`h-full rounded-full ${
                    correct ? t.correctBar : t.bar
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
        {rows.length === 0 && (
          <p
            className={`font-sans ${t.muted}`}
            style={{ fontSize: 'clamp(1rem, 2.2vw, 2rem)' }}
          >
            No answers yet.
          </p>
        )}
      </div>
    </>
  );

  if (game && rankRows) {
    return (
      <div
        className="w-full flex-1 min-h-0 grid items-center"
        style={{ gridTemplateColumns: '1fr 1fr', gap: '4vw' }}
      >
        <div
          className="flex flex-col items-start text-left"
          style={{ gap: '3vh' }}
        >
          {questionAndBars}
        </div>
        <PresentPodium
          entries={standings}
          previous={previous}
          showNames={showNames}
          unit={unit}
          limit={rankRows}
          size="split"
        />
      </div>
    );
  }

  return (
    <>
      {questionAndBars}
      <PresentStandings
        entries={standings}
        showNames={showNames}
        unit={unit}
        limit={rankRows}
      />
    </>
  );
};
