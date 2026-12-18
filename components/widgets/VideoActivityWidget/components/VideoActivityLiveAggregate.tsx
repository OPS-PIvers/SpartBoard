import React from 'react';
import type {
  VideoActivityPublicQuestion,
  VideoActivityQuestion,
} from '@/types';
import { normalizeAnswer } from '@/hooks/useQuizSession';
import { distributionFromAnswers } from '@/utils/answerDistribution';
import { groupFillInAnswers } from '@/utils/groupFillInAnswers';
import { gradeVideoActivityAnswer } from '@/utils/videoActivityGrading';
import {
  AnswerDistributionBars,
  type DistributionBarRow,
} from '@/components/common/AnswerDistributionBars';

export interface LiveAggregateProps {
  question: VideoActivityPublicQuestion;
  keyQuestion: VideoActivityQuestion | undefined;
  answers: string[];
  answerRevealed: boolean;
}

interface LiveAggregate {
  totalAnswered: number;
  rows: DistributionBarRow[];
}

const OTHER_KEY = '\u0000other';

function buildLiveAggregate({
  question,
  keyQuestion,
  answers,
  answerRevealed,
}: LiveAggregateProps): LiveAggregate {
  const options = question.options ?? [];
  if (question.type === 'FIB') {
    const key =
      answerRevealed && keyQuestion ? keyQuestion : { correctAnswer: '' };
    const { groups, otherCount, totalAnswered } = groupFillInAnswers(
      answers,
      key
    );
    const rows: DistributionBarRow[] = groups.map((g) => ({ ...g }));
    if (otherCount > 0)
      rows.push({
        key: OTHER_KEY,
        label: 'Other',
        count: otherCount,
        isCorrect: false,
        muted: true,
      });
    return { totalAnswered, rows };
  }
  if (question.type === 'MA') {
    const { totalAnswered, rows } = distributionFromAnswers(
      {
        type: 'MA',
        correctAnswer: keyQuestion?.correctAnswer ?? '',
        incorrectAnswers: options,
      },
      answers,
      () => ({ isCorrect: false })
    );
    const order = new Map(options.map((o, i) => [normalizeAnswer(o), i]));
    const at = (label: string) =>
      order.get(normalizeAnswer(label)) ?? options.length;
    return {
      totalAnswered,
      rows: [...rows].sort((a, b) => at(a.label) - at(b.label)),
    };
  }
  return distributionFromAnswers(
    {
      type: 'MC',
      correctAnswer: options[0] ?? '',
      incorrectAnswers: options.slice(1),
    },
    answers,
    (_q, label) =>
      keyQuestion
        ? gradeVideoActivityAnswer(keyQuestion, label)
        : { isCorrect: false }
  );
}

export const VideoActivityLiveAggregate: React.FC<LiveAggregateProps> = ({
  question,
  keyQuestion,
  answers,
  answerRevealed,
}) => {
  if (question.type === 'SA') {
    const count = answers.filter((a) => a.trim().length > 0).length;
    return (
      <p
        className="font-bold text-slate-600"
        style={{
          fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
        }}
        data-testid="va-live-aggregate"
      >
        {count === 0
          ? 'No answers yet'
          : count === 1
            ? '1 answer'
            : `${count} answers`}
      </p>
    );
  }
  const { totalAnswered, rows } = buildLiveAggregate({
    question,
    keyQuestion,
    answers,
    answerRevealed,
  });

  if (rows.length === 0) {
    return (
      <p
        className="font-bold text-slate-600"
        style={{
          fontSize: 'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
        }}
        data-testid="va-live-aggregate"
      >
        No answers yet
      </p>
    );
  }

  return (
    <div data-testid="va-live-aggregate">
      <AnswerDistributionBars
        rows={rows}
        total={totalAnswered}
        showCorrect={answerRevealed}
        correctLabel="Correct"
        labelSize={'min(22px, 5.5cqmin)'}
        countSize={'min(22px, 5.5cqmin)'}
        barHeight={'min(16px, 3.5cqmin)'}
        gap={'min(12px, 2.5cqmin)'}
      />
    </div>
  );
};
