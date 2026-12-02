// Quiz session phase: one union derived from the stored session fields, and the writes each teacher event makes from it.

import { deleteField } from 'firebase/firestore';
import type { QuizSession } from '@/types';
import { isReviewGame } from './quizWidgetKind';
import {
  deriveRunState,
  endSessionPatch,
  type RunState,
} from '@/utils/sessionLifecycle';

export type QuestionStep = 'answering' | 'reviewing';

export type QuizSessionPhase =
  | { kind: 'lobby'; index: number }
  | {
      kind: 'question';
      pacing: 'teacher' | 'auto';
      index: number;
      step: QuestionStep;
      autoAdvanceAt: number | null;
    }
  | { kind: 'selfPaced'; index: number }
  | { kind: 'game'; index: number; step: QuestionStep }
  | { kind: 'paused'; resumeTo: 'lobby' | 'question'; index: number }
  | { kind: 'ended'; natural: boolean };

export type QuizSessionPhaseFields = Pick<
  QuizSession,
  | 'status'
  | 'sessionMode'
  | 'currentQuestionIndex'
  | 'totalQuestions'
  | 'startedAt'
  | 'questionPhase'
  | 'autoProgressAt'
  | 'showPodiumBetweenQuestions'
  | 'widgetKind'
>;

export type QuizSessionEvent =
  { type: 'advance' } | { type: 'end' } | { type: 'everyoneAnswered' };

/** A session write; `finalize` asks the caller to turn in every unfinished response afterwards. */
export interface QuizSessionWrite {
  patch: Record<string, unknown>;
  finalize: boolean;
}

export const AUTO_ADVANCE_DELAY_MS = 5000;

/** The phase a session's stored fields describe, or null for a status Quiz never writes. */
export function deriveQuizSessionPhase(
  session: QuizSessionPhaseFields
): QuizSessionPhase | null {
  const index = session.currentQuestionIndex;
  const step: QuestionStep =
    session.questionPhase === 'reviewing' ? 'reviewing' : 'answering';
  const run = deriveRunState('quiz', session);
  if (!run) return null;
  switch (run.phase) {
    case 'waiting':
      return { kind: 'lobby', index };
    case 'paused':
      return {
        kind: 'paused',
        resumeTo: run.resumeTo === 'waiting' ? 'lobby' : 'question',
        index,
      };
    case 'ended':
      return { kind: 'ended', natural: index >= session.totalQuestions };
    case 'active':
      if (session.sessionMode === 'student')
        return { kind: 'selfPaced', index };
      if (session.sessionMode === 'game') return { kind: 'game', index, step };
      return {
        kind: 'question',
        pacing: session.sessionMode === 'auto' ? 'auto' : 'teacher',
        index,
        step,
        // A stored 0 reads as unarmed, as the old `!autoProgressAt` check did.
        autoAdvanceAt:
          session.autoProgressAt === 0
            ? null
            : (session.autoProgressAt ?? null),
      };
  }
}

/** The shared run state a quiz phase sits in. */
export function quizRunState(phase: QuizSessionPhase): RunState {
  switch (phase.kind) {
    case 'lobby':
      return { phase: 'waiting' };
    case 'paused':
      return {
        phase: 'paused',
        resumeTo: phase.resumeTo === 'lobby' ? 'waiting' : 'active',
      };
    case 'ended':
      return { phase: 'ended' };
    default:
      return { phase: 'active' };
  }
}

/** A quiz End also drops the live answer reveals, since any signed-in user can read the session doc. */
export function endQuizPatch(now: number): Record<string, unknown> {
  return { ...endSessionPatch('quiz', now), revealedAnswers: deleteField() };
}

/** The write a teacher event makes, or null when the event isn't allowed from the session's phase. */
export function quizSessionWrite(
  session: QuizSessionPhaseFields,
  event: QuizSessionEvent,
  now: number
): QuizSessionWrite | null {
  const phase = deriveQuizSessionPhase(session);
  switch (event.type) {
    case 'advance':
      return phase ? advanceWrite(session, phase, now) : null;
    case 'end':
      // End from ended still rewrites and finalizes, so a second End finishes an interrupted finalize.
      return { patch: endQuizPatch(now), finalize: true };
    case 'everyoneAnswered':
      if (
        phase?.kind !== 'question' ||
        phase.pacing !== 'auto' ||
        phase.step !== 'answering' ||
        phase.autoAdvanceAt !== null
      ) {
        return null;
      }
      return {
        patch: {
          autoProgressAt: now + AUTO_ADVANCE_DELAY_MS,
          ...(podiumOn(session) ? { questionPhase: 'reviewing' } : {}),
        },
        finalize: false,
      };
  }
}

/** The podium pause between questions is a Review game feature only. */
function podiumOn(session: QuizSessionPhaseFields): boolean {
  return session.showPodiumBetweenQuestions === true && isReviewGame(session);
}

function advanceWrite(
  session: QuizSessionPhaseFields,
  phase: QuizSessionPhase,
  now: number
): QuizSessionWrite | null {
  // A paused session moves on only through Resume, which also unpauses the assignment.
  if (phase.kind === 'paused' || phase.kind === 'ended') return null;
  if (
    (phase.kind === 'question' || phase.kind === 'game') &&
    phase.step === 'answering' &&
    podiumOn(session)
  ) {
    return {
      patch: { questionPhase: 'reviewing', autoProgressAt: null },
      finalize: false,
    };
  }
  const nextIndex = phase.index + 1;
  if (nextIndex >= session.totalQuestions) {
    return {
      patch: {
        ...endQuizPatch(now),
        currentQuestionIndex: session.totalQuestions,
        questionPhase: deleteField(),
      },
      finalize: true,
    };
  }
  return {
    patch: {
      status: 'active',
      currentQuestionIndex: nextIndex,
      autoProgressAt: null,
      questionPhase: 'answering',
      ...(session.startedAt === null ? { startedAt: now } : {}),
    },
    finalize: false,
  };
}

/** Reopen after a natural end puts the index back in range so a resume doesn't land past the last question. */
export function reopenIndexPatch(
  session: Pick<
    QuizSession,
    'currentQuestionIndex' | 'totalQuestions' | 'sessionMode'
  >
): Record<string, unknown> {
  if (
    typeof session.totalQuestions !== 'number' ||
    session.totalQuestions <= 0 ||
    session.currentQuestionIndex < session.totalQuestions
  ) {
    return {};
  }
  return {
    currentQuestionIndex: session.sessionMode === 'student' ? 0 : -1,
    questionPhase: 'answering',
  };
}

/** Reopen's session patch: the index fix plus clearing every revealed answer, so the reopened run starts with no key. */
export function reopenSessionPatch(
  session: Pick<
    QuizSession,
    'currentQuestionIndex' | 'totalQuestions' | 'sessionMode'
  >
): Record<string, unknown> {
  return { ...reopenIndexPatch(session), revealedAnswers: deleteField() };
}

/** The question the class sees at `index`: matched by the session's frozen id, so a reordered library quiz never reveals another question's key. */
export function sessionQuestionAt<Q extends { id: string }>(
  session: Pick<QuizSession, 'publicQuestions' | 'bankSlots'>,
  questions: readonly Q[],
  index: number
): Q | undefined {
  if (index < 0) return undefined;
  const frozen = session.publicQuestions;
  // Bank sessions and per-period sessions (questions kept in content) have no frozen order here.
  if (!frozen || frozen.length === 0 || (session.bankSlots?.length ?? 0) > 0)
    return questions[index];
  const id = frozen[index]?.id;
  return id ? questions.find((q) => q.id === id) : undefined;
}

/** The session's question count for reveal: its frozen order when it has one. */
export function sessionQuestionCount(
  session: Pick<QuizSession, 'publicQuestions' | 'bankSlots'>,
  questions: readonly unknown[]
): number {
  const frozen = session.publicQuestions;
  return frozen && frozen.length > 0 && !(session.bankSlots?.length ?? 0)
    ? frozen.length
    : questions.length;
}

/** How many leading questions the live auto-reveal may show; an ended run stops at the last question the class reached. */
export function autoRevealCount(
  session: Pick<
    QuizSession,
    'status' | 'currentQuestionIndex' | 'questionPhase' | 'sessionMode'
  >,
  questionCount: number
): number {
  const reached =
    session.status === 'ended'
      ? session.sessionMode === 'student'
        ? questionCount
        : session.currentQuestionIndex + 1
      : session.questionPhase === 'reviewing'
        ? session.currentQuestionIndex + 1
        : session.currentQuestionIndex;
  return Math.max(0, Math.min(reached, questionCount));
}

/** Whether two phases are the same step of the run; a re-armed auto-advance timer doesn't count as a move. */
export function sameQuizSessionPhase(
  a: QuizSessionPhase | null,
  b: QuizSessionPhase | null
): boolean {
  if (!a || !b) return a === b;
  const strip = (p: QuizSessionPhase) =>
    p.kind === 'question' ? { ...p, autoAdvanceAt: null } : p;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

/** The write for an event the teacher saw on `seen`, or null when the stored session has since moved on. */
export function checkedQuizSessionWrite(
  seen: QuizSessionPhaseFields,
  stored: QuizSessionPhaseFields | undefined,
  event: QuizSessionEvent,
  now: number
): QuizSessionWrite | null {
  if (!stored) return null;
  if (
    !sameQuizSessionPhase(
      deriveQuizSessionPhase(seen),
      deriveQuizSessionPhase(stored)
    )
  ) {
    return null;
  }
  return quizSessionWrite(stored, event, now);
}
