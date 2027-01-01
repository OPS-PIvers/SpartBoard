import React from 'react';
import type { QuizQuestion, QuizSection } from '@/types';
import { MathText } from '@/components/common/MathText';
import { SectionLabel } from '@/components/common/SectionLabel';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import {
  gatePartFor,
  partGateNote,
  questionPartLabels,
} from '@/utils/quizPartGroups';

const pointWord = (n: number): string => (n === 1 ? 'point' : 'points');

export const ImportSectionHeading: React.FC<{
  section: QuizSection;
  showDirections: boolean;
}> = ({ section, showDirections }) => {
  const facts = [
    ...(section.chooseCount
      ? [`Students answer ${section.chooseCount} of these`]
      : []),
    ...(section.notScored ? ['Not scored'] : []),
    ...(section.notScored && section.awardPoints
      ? [
          `${section.awardPoints} ${pointWord(section.awardPoints)} for everyone who submits`,
        ]
      : []),
    ...(section.stopAfter ? ['Wait for teacher after this section'] : []),
  ];
  return (
    <li className="px-1 pt-1 text-xs text-slate-600">
      <p className="font-bold">{[section.title, ...facts].join(' · ')}</p>
      {showDirections && section.directions && (
        <p className="mt-0.5 whitespace-pre-line wrap-break-word">
          {section.directions}
        </p>
      )}
    </li>
  );
};

export const ImportQuestionFacts: React.FC<{
  question: QuizQuestion;
  questions: QuizQuestion[];
  showPoints: boolean;
}> = ({ question, questions, showPoints }) => {
  const part = questionPartLabels(questions).get(question.id);
  return (
    <>
      {part && (
        <StatusBadge tone="neutral" shape="tag">
          {part}
        </StatusBadge>
      )}
      {gatePartFor(question, questions) && (
        <span className="order-last basis-full text-xs text-slate-500">
          {partGateNote(part)}
        </span>
      )}
      {showPoints && question.points !== undefined && (
        <span className="text-xs text-slate-500">
          {question.points} {pointWord(question.points)}
        </span>
      )}
    </>
  );
};

export const ImportCategories: React.FC<{ question: QuizQuestion }> = ({
  question,
}) => {
  const pairs = parseCategorizeAnswer(question.correctAnswer);
  const loose = pairs.filter((p) => !p.category).map((p) => p.card);
  const placed = loose.length < pairs.length;
  return (
    <div className="space-y-1 text-sm text-slate-700">
      <SectionLabel as="p" tracking="wider" space="none">
        Categories
      </SectionLabel>
      <ul className="space-y-0.5">
        {categoriesOf(question).map((category) => (
          <li key={category}>
            <span className="font-bold">
              <MathText text={category} />
            </span>
            {placed && ': '}
            {pairs
              .filter((p) => p.category === category)
              .map((p) => p.card)
              .join(', ')}
          </li>
        ))}
      </ul>
      {loose.length > 0 && (
        <p className="text-xs text-slate-500">
          {placed ? 'Uncategorized' : 'Cards'}: {loose.join(', ')}
        </p>
      )}
    </div>
  );
};
