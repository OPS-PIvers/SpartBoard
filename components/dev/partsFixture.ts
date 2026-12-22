import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import type {
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizSession,
} from '@/types';
import { beaverStimulus } from './passageFixture';
import { makeTimedQuizSession } from './sessionViewsMocks';

const PART_A_ANSWER = 'Beavers keep working to protect their home.';

export const partsQuestions: QuizQuestion[] = [
  {
    id: 'pt-a',
    type: 'MC',
    text: 'What is the main idea of the passage?',
    correctAnswer: PART_A_ANSWER,
    incorrectAnswers: [
      'Beavers are the heaviest animals in the creek.',
      'Leaves change the color of the water.',
      'Beavers build dams only once.',
    ],
    timeLimit: 0,
    points: 1,
    partGroup: 'pt-beavers',
    stimulusIds: [beaverStimulus.id],
  },
  {
    id: 'pt-b',
    type: 'MA',
    text: 'Which details from the passage best support your answer to Part A?',
    correctAnswer:
      'A dam is never really finished.|The beaver swims over to patch the leak.',
    incorrectAnswers: [
      'The water turns the color of weak tea.',
      'A beaver is about as heavy as a second grader.',
      'Leaves drift past the rocks.',
    ],
    selectCount: 2,
    timeLimit: 0,
    points: 2,
    allowPartialCredit: true,
    partGroup: 'pt-beavers',
    needsPartA: true,
    stimulusIds: [beaverStimulus.id],
  },
  {
    id: 'pt-select',
    type: 'MA',
    text: 'Which two materials do beavers use to build a dam?',
    correctAnswer: 'Sticks|Mud',
    incorrectAnswers: ['Ice', 'Shells', 'Feathers'],
    selectCount: 2,
    timeLimit: 0,
    points: 2,
  },
  {
    id: 'pt-order',
    type: 'Ordering',
    text: 'Put the steps of building a dam in order.',
    correctAnswer: 'Push sticks into the mud|Pile on stones|Pack the gaps',
    incorrectAnswers: [],
    timeLimit: 0,
    points: 3,
    allowPartialCredit: true,
    orderingCredit: 'position',
  },
];

export const partsQuiz = (): QuizData => ({
  id: 'dev-parts-quiz',
  title: 'The Builders of Cold Creek',
  createdAt: 1,
  updatedAt: 1,
  questions: partsQuestions,
  stimuli: [beaverStimulus],
});

export const partsSession = (): QuizSession => ({
  ...makeTimedQuizSession('active'),
  quizTitle: 'The Builders of Cold Creek',
  totalQuestions: partsQuestions.length,
  publicQuestions: partsQuestions.map((q) => toPublicQuestion(q)),
  stimuli: [beaverStimulus],
});

export function partsResults(): {
  session: QuizSession;
  response: QuizResponse & { _responseKey: string };
} {
  const answers: [string, string, boolean][] = [
    ['pt-a', 'Leaves change the color of the water.', false],
    ['pt-b', partsQuestions[1].correctAnswer, false],
    ['pt-select', 'Sticks|Mud', true],
    ['pt-order', partsQuestions[3].correctAnswer, true],
  ];
  return {
    session: {
      ...partsSession(),
      status: 'ended',
      scoreVisibility: 'score-responses-and-answers',
      revealedAnswers: Object.fromEntries(
        partsQuestions.map((q) => [q.id, q.correctAnswer])
      ),
    },
    response: {
      _responseKey: 'student-1',
      studentUid: 'student-1',
      joinedAt: 1_700_000_000_000,
      status: 'completed',
      completedAttempts: 1,
      submittedAt: 1_700_000_000_000,
      score: 63,
      scorePoints: { earned: 5, possible: 8, attempt: 1 },
      answers: answers.map(([questionId, answer, isCorrect]) => ({
        questionId,
        answer,
        isCorrect,
        answeredAt: 1_700_000_000_000,
      })),
    },
  };
}
