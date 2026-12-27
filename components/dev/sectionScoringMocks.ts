import { toPublicQuestion } from '@/hooks/quizSession/publicQuestion';
import type {
  QuizData,
  QuizQuestion,
  QuizResponse,
  QuizSession,
} from '@/types';
import { sessionSectionsFor } from '@/utils/quizSections';
import { makeQuizSession, NOW } from './sessionViewsMocks';

const AGREE = ['Not yet', 'Almost', 'Yes'];

const mc = (
  id: string,
  text: string,
  correctAnswer: string,
  incorrectAnswers: string[]
): QuizQuestion => ({
  id,
  type: 'MC',
  text,
  timeLimit: 0,
  correctAnswer,
  incorrectAnswers,
  points: 1,
});

const reflection = (id: string, text: string): QuizQuestion => ({
  ...mc(id, text, '', AGREE),
  optionOrder: [0, 1, 2],
  keepOptionOrder: true,
});

export const sectionScoringQuiz = (): QuizData => ({
  id: 'section-scoring-quiz',
  title: 'Unit 2 Reading Check',
  createdAt: NOW,
  updatedAt: NOW,
  questions: [
    {
      id: 'ss-fluency',
      type: 'free-response',
      teacherScored: true,
      text: 'Read the lighthouse passage aloud to your teacher.',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 6,
    },
    mc('ss-main', 'Why does Mina climb the tower?', 'To light the lamp', [
      'To hide from the storm',
      'To look for her brother',
      'To ring the bell',
    ]),
    mc('ss-word', 'What does "steady" mean in the passage?', 'Not moving', [
      'Very bright',
      'Quite heavy',
      'Almost empty',
    ]),
    reflection('ss-reread', 'I went back to the text to check my answers.'),
    {
      id: 'ss-goal',
      type: 'free-response',
      text: 'What is one reading goal for next week?',
      timeLimit: 0,
      correctAnswer: '',
      incorrectAnswers: [],
      points: 1,
    },
  ],
  sections: [
    { id: 'ss-1', title: 'Fluency' },
    { id: 'ss-2', title: 'Show What You Know' },
    {
      id: 'ss-3',
      title: 'Self-Reflection',
      directions: 'Think about how you read today.',
      notScored: true,
      awardPoints: 2,
    },
  ],
  order: [
    { kind: 'section', id: 'ss-1' },
    { kind: 'question', id: 'ss-fluency' },
    { kind: 'section', id: 'ss-2' },
    { kind: 'question', id: 'ss-main' },
    { kind: 'question', id: 'ss-word' },
    { kind: 'section', id: 'ss-3' },
    { kind: 'question', id: 'ss-reread' },
    { kind: 'question', id: 'ss-goal' },
  ],
});

export function sectionScoringSession(
  status: QuizSession['status']
): QuizSession {
  const quiz = sectionScoringQuiz();
  return {
    ...makeQuizSession(status),
    quizTitle: quiz.title,
    totalQuestions: quiz.questions.length,
    publicQuestions: quiz.questions.map((q) => toPublicQuestion(q)),
    sections: sessionSectionsFor(quiz),
  };
}

export function sectionScoringResponses(): QuizResponse[] {
  const response = (
    n: number,
    main: string,
    word: string,
    reread: string,
    goal: string,
    fluency?: number
  ): QuizResponse => ({
    _responseKey: `pin-Period 3-100${n}`,
    studentUid: `pin-Period 3-100${n}`,
    pin: `100${n}`,
    joinedAt: NOW - 540_000,
    status: 'completed',
    answers: Object.entries({
      'ss-main': main,
      'ss-word': word,
      'ss-reread': reread,
      'ss-goal': goal,
    }).map(([questionId, answer], i) => ({
      questionId,
      answer,
      answeredAt: NOW - 480_000 + i * 1000,
    })),
    score: null,
    submittedAt: NOW - 400_000,
    classPeriod: 'Period 3',
    completedAttempts: 1,
    ...(fluency === undefined
      ? {}
      : {
          grading: {
            'ss-fluency': {
              pointsAwarded: fluency,
              gradedBy: 'mock-user-id',
              gradedAt: NOW - 200_000,
            },
          },
        }),
  });
  return [
    response(
      1,
      'To light the lamp',
      'Not moving',
      'Yes',
      'Read every night.',
      5
    ),
    response(
      2,
      'To ring the bell',
      'Not moving',
      'Almost',
      'Slow down at hard words.',
      4
    ),
    response(
      3,
      'To light the lamp',
      'Very bright',
      'Yes',
      'Ask more questions.'
    ),
    {
      ...response(4, 'To light the lamp', 'Not moving', 'Yes', ''),
      status: 'in-progress',
      submittedAt: null,
      completedAttempts: 0,
    },
  ];
}
