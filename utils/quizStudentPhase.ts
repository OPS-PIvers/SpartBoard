import {
  isAnswerSubmitted,
  type QuizPublicQuestion,
  type QuizResponse,
  type QuizSession,
} from '@/types';
import { deriveQuizSessionPhase } from '@/utils/quizSessionPhase';
import {
  openedPartFor,
  partGrantKeys,
  partsDoneOf,
  periodOfResponse,
  sessionHasStops,
  totalParts,
} from '@/utils/quizParts';

export function isAttemptSubmitted(
  response: Pick<QuizResponse, 'status'> | null | undefined
): boolean {
  return response?.status === 'completed';
}

export function needsAttemptClock(
  session: Pick<QuizSession, 'sessionMode' | 'timeLimitMinutes'>,
  response: Pick<QuizResponse, 'status' | 'attemptStartedAt'> | null | undefined
): boolean {
  return (
    session.sessionMode === 'student' &&
    session.timeLimitMinutes != null &&
    response != null &&
    !isAttemptSubmitted(response) &&
    response.attemptStartedAt == null
  );
}

export function isAttemptStarted(
  response: Pick<QuizResponse, 'status' | 'answers'> | null | undefined
): boolean {
  return (
    response?.status === 'in-progress' || (response?.answers?.length ?? 0) > 0
  );
}

export function isAtAttemptCap(
  session: Pick<QuizSession, 'attemptLimit'>,
  response:
    | Pick<QuizResponse, 'completedAttempts' | 'discardedAttempts'>
    | null
    | undefined
): boolean {
  const limit = session.attemptLimit ?? null;
  return (
    limit !== null &&
    (response?.completedAttempts ?? 0) + (response?.discardedAttempts ?? 0) >=
      limit
  );
}

export type QuizJoinGate = 'pending' | 'gate' | 'pin' | 'blocked';

export type QuizJoinStep =
  | {
      kind: 'entry';
      periods: string[] | null;
      selectedPeriod: string | null;
    }
  | { kind: 'joined' }
  | { kind: 'excluded' };

export interface QuizJoinFlow {
  gate: QuizJoinGate;
  step: QuizJoinStep;
  autoJoinError: string | null;
  terminalError: string | null;
  passwordFor: string | null;
}

export type QuizJoinFlowEvent =
  | { type: 'gateResolved'; gate: Exclude<QuizJoinGate, 'pending'> }
  | { type: 'usePin' }
  | { type: 'joinBlocked' }
  | { type: 'periodsNeeded'; periods: string[] }
  | { type: 'periodPicked'; period: string }
  | { type: 'periodBack' }
  | { type: 'lookupFailed' }
  | { type: 'joined' }
  | { type: 'excluded' }
  | { type: 'autoJoinFailed'; message: string }
  | { type: 'reviewUnavailable'; message: string }
  | { type: 'passwordNeeded'; sessionId: string }
  | { type: 'passwordAccepted' };

export function initialQuizJoinFlow(opts: {
  previewing: boolean;
  lookupFirst: boolean;
}): QuizJoinFlow {
  return {
    gate: opts.lookupFirst ? 'pending' : 'pin',
    step: opts.previewing
      ? { kind: 'joined' }
      : {
          kind: 'entry',
          periods: null,
          selectedPeriod: null,
        },
    autoJoinError: null,
    terminalError: null,
    passwordFor: null,
  };
}

export function quizJoinFlowReducer(
  flow: QuizJoinFlow,
  event: QuizJoinFlowEvent
): QuizJoinFlow {
  switch (event.type) {
    case 'gateResolved':
      return flow.gate === 'pending' ? { ...flow, gate: event.gate } : flow;
    case 'autoJoinFailed':
      return { ...flow, autoJoinError: event.message };
    case 'reviewUnavailable':
      return { ...flow, terminalError: event.message };
    case 'passwordNeeded':
      return { ...flow, passwordFor: event.sessionId };
    case 'passwordAccepted':
      return { ...flow, passwordFor: null };
    default:
      break;
  }
  const { step } = flow;
  if (step.kind !== 'entry') return flow;
  const withStep = (next: QuizJoinStep): QuizJoinFlow => ({
    ...flow,
    step: next,
  });
  switch (event.type) {
    case 'usePin':
      return flow.gate === 'gate' ? { ...flow, gate: 'pin' } : flow;
    case 'joinBlocked':
      return { ...flow, gate: 'blocked' };
    case 'periodsNeeded':
      return withStep({ ...step, periods: event.periods });
    case 'periodPicked':
      return step.periods
        ? withStep({ ...step, selectedPeriod: event.period })
        : flow;
    case 'periodBack':
      return withStep({ ...step, periods: null, selectedPeriod: null });
    case 'lookupFailed':
      return withStep({ ...step, periods: null });
    case 'joined':
      return withStep({ kind: 'joined' });
    case 'excluded':
      return withStep({ kind: 'excluded' });
  }
}

export type QuizStudentScreen =
  | { kind: 'listenerError' }
  | { kind: 'periodLocked'; started: boolean }
  | { kind: 'loadingQuestions' }
  | { kind: 'game'; response: QuizResponse }
  | { kind: 'paused' }
  | { kind: 'waiting' }
  | { kind: 'submitted'; response: QuizResponse; completed: boolean }
  | { kind: 'loadingResponse' }
  | { kind: 'removed' }
  | {
      kind: 'heldAtStop';
      response: QuizResponse;
      nextPart: number;
      ready: boolean;
    }
  | { kind: 'reviewing'; response: QuizResponse; question: QuizPublicQuestion }
  | { kind: 'micCheck'; response: QuizResponse }
  | {
      kind: 'answering';
      response: QuizResponse;
      question: QuizPublicQuestion | undefined;
      alreadyAnswered: boolean;
    }
  | { kind: 'results' };

export interface QuizStudentScreenInput {
  session: QuizSession;
  response: QuizResponse | null;
  hasError: boolean;
  periodLocked: boolean;
  questionsPending: boolean;
  wordingPending?: boolean;
  needsMicCheck: boolean;
  hadResponse: boolean;
}

export function deriveQuizStudentScreen(
  input: QuizStudentScreenInput
): QuizStudentScreen {
  const { session, response } = input;
  const submitted = isAttemptSubmitted(response);

  if (input.hasError && !response) return { kind: 'listenerError' };
  if (input.periodLocked && !submitted) {
    return { kind: 'periodLocked', started: isAttemptStarted(response) };
  }
  if (input.wordingPending) return { kind: 'loadingQuestions' };
  if (input.questionsPending && session.status !== 'ended' && !submitted) {
    return { kind: 'loadingQuestions' };
  }
  if (session.sessionMode === 'game' && response) {
    return { kind: 'game', response };
  }

  const phase = deriveQuizSessionPhase(session);
  if (phase?.kind === 'paused') return { kind: 'paused' };
  if (phase?.kind === 'lobby') return { kind: 'waiting' };
  if (!phase || phase.kind === 'ended') return { kind: 'results' };

  if (response && (submitted || isAtAttemptCap(session, response))) {
    return { kind: 'submitted', response, completed: submitted };
  }
  if (!response) {
    return { kind: input.hadResponse ? 'removed' : 'loadingResponse' };
  }
  if (typeof response.supportRun?.pausedAt === 'number')
    return { kind: 'paused' };

  const partsDone = partsDoneOf(response);
  if (
    sessionHasStops(session) &&
    response.partHeld === true &&
    partsDone > 0 &&
    partsDone < totalParts(session.sections)
  ) {
    const opened = openedPartFor(
      session.partsOpen,
      periodOfResponse(session, response),
      partGrantKeys(response)
    );
    return {
      kind: 'heldAtStop',
      response,
      nextPart: partsDone + 1,
      ready: opened > partsDone,
    };
  }

  const question =
    session.currentQuestionIndex >= 0
      ? (session.publicQuestions ?? [])[session.currentQuestionIndex]
      : undefined;
  if (session.questionPhase === 'reviewing' && question) {
    return { kind: 'reviewing', response, question };
  }
  if (input.needsMicCheck) return { kind: 'micCheck', response };
  return {
    kind: 'answering',
    response,
    question,
    alreadyAnswered: question
      ? response.answers.some(
          (a) => a.questionId === question.id && isAnswerSubmitted(a)
        )
      : false,
  };
}

export interface QuestionStepState {
  questionId: string | undefined;
  alreadyAnswered: boolean;
  submitted: boolean;
  timeLeft: number | null;
  timedOutFor: string | null;
  expired: boolean;
}

export type QuestionStepEvent =
  | {
      type: 'question';
      questionId: string | undefined;
      alreadyAnswered: boolean;
      timeLimit: number;
      carry?: QuestionTimerCarry;
    }
  /** The listener changed whether this question counts as answered; ignored mid-submit. */
  | { type: 'answeredChanged'; alreadyAnswered: boolean; inFlight: boolean }
  | { type: 'tick' }
  /** The countdown ran out on this question (see `questionTimedOut`); sends its answer once. */
  | { type: 'timeout'; questionId: string }
  | { type: 'submit' }
  | { type: 'submitFailed' };

export interface QuestionTimerCarry {
  secondsLeft: number | null;
  expired: boolean;
}

export function initialQuestionStep(
  questionId: string | undefined,
  alreadyAnswered: boolean,
  timeLimit: number,
  carry?: QuestionTimerCarry
): QuestionStepState {
  const expired = timeLimit > 0 && carry?.expired === true;
  const start =
    carry?.secondsLeft != null
      ? Math.min(timeLimit, Math.max(1, carry.secondsLeft))
      : timeLimit;
  const runs =
    timeLimit > 0 &&
    !expired &&
    (carry?.secondsLeft != null ? true : !alreadyAnswered);
  return {
    questionId,
    alreadyAnswered,
    submitted: alreadyAnswered,
    timeLeft: runs ? start : null,
    timedOutFor: null,
    expired,
  };
}

export function questionTimedOut(
  state: QuestionStepState,
  questionId: string | undefined,
  submitting: boolean,
  timerLive: boolean = !state.submitted
): questionId is string {
  return (
    state.timeLeft !== null &&
    state.timeLeft <= 0 &&
    timerLive &&
    !state.expired &&
    !submitting &&
    questionId !== undefined &&
    state.timedOutFor !== questionId
  );
}

export function questionTimeLocked(
  studentPaced: boolean,
  state: QuestionStepState,
  savedTimedOut: boolean
): boolean {
  return studentPaced && (state.expired || savedTimedOut);
}

const TIMER_KEY = 'sb_quiz_question_timer';

function timerKey(sessionId: string, attempt: number, questionId: string) {
  return `${TIMER_KEY}:${sessionId}:${attempt}:${questionId}`;
}

export function readQuestionTimer(
  sessionId: string,
  attempt: number,
  questionId: string
): QuestionTimerCarry {
  try {
    const raw = window.sessionStorage.getItem(
      timerKey(sessionId, attempt, questionId)
    );
    const left = raw === null ? NaN : Number(raw);
    if (!Number.isFinite(left)) return { secondsLeft: null, expired: false };
    return { secondsLeft: left, expired: left <= 0 };
  } catch {
    return { secondsLeft: null, expired: false };
  }
}

export function writeQuestionTimer(
  sessionId: string,
  attempt: number,
  questionId: string,
  secondsLeft: number
): void {
  try {
    window.sessionStorage.setItem(
      timerKey(sessionId, attempt, questionId),
      String(Math.max(0, secondsLeft))
    );
  } catch {
    // Storage can be off in private mode; the countdown then restarts on a reload.
  }
}

export function questionStepReducer(
  state: QuestionStepState,
  event: QuestionStepEvent
): QuestionStepState {
  switch (event.type) {
    case 'question':
      return event.questionId === state.questionId
        ? state
        : initialQuestionStep(
            event.questionId,
            event.alreadyAnswered,
            event.timeLimit,
            event.carry
          );
    case 'answeredChanged':
      if (event.alreadyAnswered === state.alreadyAnswered || event.inFlight) {
        return state;
      }
      return {
        ...state,
        alreadyAnswered: event.alreadyAnswered,
        submitted: event.alreadyAnswered,
      };
    case 'tick':
      return state.timeLeft === null
        ? state
        : { ...state, timeLeft: state.timeLeft - 1 };
    case 'timeout':
      return state.timedOutFor === event.questionId
        ? state
        : {
            ...state,
            timedOutFor: event.questionId,
            submitted: true,
            expired: true,
          };
    case 'submit':
      return state.submitted ? state : { ...state, submitted: true };
    case 'submitFailed':
      return state.submitted
        ? { ...state, submitted: false, expired: false }
        : state;
  }
}
