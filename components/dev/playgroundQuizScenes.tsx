// Quiz views the Playground had no scene for: Preview and a colleague's quiz on a shared board.

import React from 'react';
import type { QuizData } from '@/types';
import { QuizPreview } from '@/components/widgets/QuizWidget/components/QuizPreview';
import { SharedBoardItemPanel } from '@/components/sharedBoard/SharedBoardItemGate';

const DAY = 86_400_000;
const NOW = Date.now();
const noop = (): void => undefined;

/** A full cells quiz with every question type a teacher writes. */
const CELLS_QUIZ: QuizData = {
  id: 'pg-quiz-cells',
  title: 'Cell Structure Check',
  createdAt: NOW - 14 * DAY,
  updatedAt: NOW - DAY,
  questions: [
    {
      id: 'c1',
      type: 'MC',
      text: 'Which part of the cell controls what goes in and out?',
      timeLimit: 0,
      correctAnswer: 'Cell membrane',
      incorrectAnswers: ['Nucleus', 'Cytoplasm', 'Ribosome'],
      points: 1,
    },
    {
      id: 'c2',
      type: 'MA',
      text: 'Which parts are found in plant cells but not animal cells?',
      timeLimit: 0,
      correctAnswer: 'Cell wall|Chloroplast',
      incorrectAnswers: ['Mitochondria', 'Nucleus'],
      points: 2,
      allowPartialCredit: true,
    },
    {
      id: 'c3',
      type: 'FIB',
      text: 'The ____ holds the cell’s DNA.',
      timeLimit: 0,
      correctAnswer: 'nucleus',
      incorrectAnswers: [],
      points: 1,
    },
    {
      id: 'c4',
      type: 'Matching',
      text: 'Match each part to its job.',
      timeLimit: 0,
      correctAnswer:
        'Mitochondria:Releases energy|Ribosome:Makes proteins|Chloroplast:Makes food from light|Vacuole:Stores water',
      incorrectAnswers: [],
      points: 4,
    },
    {
      id: 'c5',
      type: 'Ordering',
      text: 'Order these from smallest to largest.',
      timeLimit: 0,
      correctAnswer: 'Cell|Tissue|Organ|Organ system',
      incorrectAnswers: [],
      points: 2,
    },
    {
      id: 'c6',
      type: 'free-response',
      text: 'Explain why a muscle cell needs more mitochondria than a skin cell.',
      stimulusIds: ['cells-reading'],
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 4,
    },
  ],
  stimuli: [
    {
      id: 'cells-reading',
      type: 'text',
      url: '',
      label: 'Reading',
      text: 'Mitochondria release energy from food. Cells that work hard, like muscle cells, need a lot of energy. A muscle cell can hold thousands of mitochondria. A skin cell does less work and holds far fewer.',
    },
  ],
};

export const QuizPreviewScene: React.FC = () => (
  <QuizPreview
    quiz={CELLS_QUIZ}
    onBack={noop}
    passageToolsOn
    stimulusQuotesOn
  />
);

export const QuizSharedScene: React.FC = () => (
  <SharedBoardItemPanel
    label="quiz"
    onCopy={() => Promise.resolve('')}
    onCopied={noop}
  >
    <QuizPreview quiz={CELLS_QUIZ} />
  </SharedBoardItemPanel>
);
