import type {
  FlashcardSession,
  GradeResult,
  QuizData,
  QuizQuestion,
  QuizResponse,
  StaffResponseFields,
} from '@/types';
import {
  flashcardExpectedAnswer,
  flashcardPrompt,
  type FlashcardResultRecord,
} from '@/utils/flashcardResults';

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, ' ').trim();

const hasTypedAnswers = (session: FlashcardSession): boolean =>
  session.checkMode !== 'speak' && session.checkMode !== 'flashcards';

export const flashcardQuizQuestions = (
  session: FlashcardSession
): QuizQuestion[] =>
  session.cards.map((card) => ({
    id: card.id,
    timeLimit: 0,
    text: oneLine(flashcardPrompt(session, card)),
    type: 'FIB',
    correctAnswer: hasTypedAnswers(session)
      ? oneLine(flashcardExpectedAnswer(session, card))
      : '',
    incorrectAnswers: [],
    points: 1,
  }));

export const flashcardQuizData = (
  session: FlashcardSession,
  title: string
): QuizData => ({
  id: session.id,
  title,
  questions: flashcardQuizQuestions(session),
  createdAt: 0,
  updatedAt: 0,
});

const logFor = (
  result: FlashcardResultRecord,
  session: FlashcardSession
): NonNullable<FlashcardResultRecord['answerLog']> => {
  const log = result.answerLog ?? [];
  const term = new Map(session.cards.map((card) => [card.id, card.term]));
  if (session.checkMode === 'speak')
    return log.map((entry) => ({
      ...entry,
      response: oneLine(term.get(entry.cardId) ?? ''),
    }));
  if (session.checkMode === 'flashcards' && log.length === 0)
    return session.cards.map((card) => ({
      cardId: card.id,
      response: oneLine(flashcardExpectedAnswer(session, card)),
      correct: true,
    }));
  return log;
};

export const flashcardQuizResponse = (
  result: FlashcardResultRecord & StaffResponseFields,
  session: FlashcardSession,
  classLabel?: string
): QuizResponse => {
  const submitted = typeof result.submittedAt === 'number';
  const accepted = new Set(
    (result.flags ?? [])
      .filter((flag) => flag.accepted === true)
      .map((flag) => flag.cardId)
  );
  const log = submitted ? logFor(result, session) : [];
  const total = result.total ?? 0;
  return {
    _responseKey: result.studentUid,
    studentUid: result.studentUid,
    pin: '',
    joinedAt: 0,
    status: submitted ? 'completed' : 'in-progress',
    answers: log.map((entry) => ({
      questionId: entry.cardId,
      answer: entry.response,
      answeredAt: result.submittedAt ?? 0,
      isCorrect: entry.correct === true || accepted.has(entry.cardId),
    })),
    score:
      submitted && total > 0
        ? Math.round(((result.score ?? 0) / total) * 100)
        : null,
    submittedAt: submitted ? (result.submittedAt ?? null) : null,
    ...(submitted && log.length > 0
      ? { servedQuestionIds: log.map((entry) => entry.cardId) }
      : {}),
    ...(classLabel ? { classPeriod: classLabel } : {}),
    tabSwitchWarnings: 0,
    ...(result.staffEmail
      ? { staffEmail: result.staffEmail, staffName: result.staffName ?? '' }
      : {}),
  };
};

export const flashcardGradeFn = (
  question: QuizQuestion,
  _answer: string,
  response?: QuizResponse
): GradeResult => {
  const entry = response?.answers.find((a) => a.questionId === question.id);
  if (!entry) {
    return {
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: 1,
      state: 'not-attempted',
    };
  }
  const isCorrect = entry.isCorrect === true;
  return {
    isCorrect,
    pointsEarned: isCorrect ? 1 : 0,
    pointsMax: 1,
    state: 'scored',
  };
};
