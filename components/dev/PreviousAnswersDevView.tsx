// DEV-only: a retake with "Show past attempts" on each question; ?q=ma|over|mc|fib|written, ?marks=1, ?hand=0.
import React from 'react';
import { ActiveQuiz } from '@/components/quiz/QuizStudentApp';
import {
  PreviousAnswersLoaderContext,
  type PreviousAnswer,
  type PreviousAnswersLoader,
} from '@/hooks/useMyPreviousAnswers';
import type { QuizPublicQuestion, QuizResponse, QuizSession } from '@/types';
import {
  makeTimedQuizSession,
  makeTimedStudentResponse,
} from './sessionViewsMocks';

const noop = (): Promise<void> => Promise.resolve();

const QUESTIONS: Record<string, QuizPublicQuestion> = {
  ma: {
    id: 'p-ma',
    type: 'MA',
    text: 'Select every fraction equal to 1/2.',
    choices: ['2/4', '4/6', '3/6', '5/9', '4/8', '1/3'],
  } as QuizPublicQuestion,
  mc: {
    id: 'p-mc',
    type: 'MC',
    text: 'Which fraction is largest?',
    choices: ['2/3', '3/5', '5/9'],
  } as QuizPublicQuestion,
  fib: {
    id: 'p-fib',
    type: 'FIB',
    text: 'The bottom number of a fraction is the ________.',
    blankCount: 1,
  } as QuizPublicQuestion,
  written: {
    id: 'p-written',
    type: 'free-response',
    text: 'Explain how you know 2/4 and 1/2 are equal.',
  } as QuizPublicQuestion,
};

const PREVIOUS: Record<string, PreviousAnswer> = {
  ma: {
    questionId: 'p-ma',
    answer: '2/4|4/6|4/8',
    isCorrect: false,
    earnedPoints: 1,
    possiblePoints: 2,
    rightPicks: ['2/4', '4/8'],
  },
  // Picked more than the key holds: no per-pick marks.
  over: {
    questionId: 'p-ma',
    answer: '2/4|4/6|4/8|1/3',
    isCorrect: false,
    earnedPoints: 0,
    possiblePoints: 2,
  },
  mc: {
    questionId: 'p-mc',
    answer: '3/5',
    isCorrect: false,
    earnedPoints: 0,
    possiblePoints: 1,
  },
  fib: {
    questionId: 'p-fib',
    answer: 'denominator',
    isCorrect: true,
    earnedPoints: 1,
    possiblePoints: 1,
  },
  written: {
    questionId: 'p-written',
    answer:
      '<p>If you cut a pizza into 4 pieces and eat 2, you ate half of it. Both fractions cover the same amount.</p>',
    earnedPoints: 3,
    possiblePoints: 4,
  },
};

const params = new URLSearchParams(window.location.search);

export const PreviousAnswersDevView: React.FC = () => {
  const which = params.get('q') ?? 'ma';
  const marks = params.get('marks') === '1';
  const copy = params.get('copy') === '1';
  const question = QUESTIONS[which === 'over' ? 'ma' : which] ?? QUESTIONS.ma;
  const previous = PREVIOUS[which] ?? PREVIOUS.ma;
  const session: QuizSession = {
    ...makeTimedQuizSession('active'),
    timeLimitMinutes: null,
    attemptLimit: 3,
    showPreviousAnswers: true,
    showPreviousVerdicts: marks,
    allowPreviousAnswerCopy: copy,
    blockCopyPaste: copy,
    handRaiseEnabled: params.get('hand') !== '0',
    publicQuestions: [question],
    totalQuestions: 1,
  };
  const response: QuizResponse = {
    ...makeTimedStudentResponse(20 * 60_000),
    status: 'joined',
    completedAttempts: 1,
  };
  // The server sends marks only when the teacher turned them on.
  const sent: PreviousAnswer = marks
    ? previous
    : { questionId: previous.questionId, answer: previous.answer };
  const loader: PreviousAnswersLoader = () =>
    Promise.resolve({ attempt: 1, answers: [sent] });
  return (
    <PreviousAnswersLoaderContext.Provider value={loader}>
      <div className="h-full overflow-y-auto">
        <ActiveQuiz
          key={`${which}-${marks}-${copy}`}
          session={session}
          currentQuestion={question}
          alreadyAnswered={false}
          myResponse={response}
          onAnswer={noop}
          onCommitRecording={noop}
          onRetryRecordingUpload={noop}
          canRetryRecordingUpload={() => false}
          onMarkUnresponded={noop}
          noticeAckedAt={null}
          onAcknowledgeNotice={() => undefined}
          onComplete={noop}
          reportTabSwitch={() => Promise.resolve(0)}
          onSetHandRaised={noop}
          handRaised={false}
          warningCount={0}
          onRecordStimulusPlay={noop}
          onReportStimulusError={noop}
        />
      </div>
    </PreviousAnswersLoaderContext.Provider>
  );
};
