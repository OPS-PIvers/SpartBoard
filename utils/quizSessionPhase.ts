import { deleteField } from 'firebase/firestore';
import type { QuizSession } from '@/types';
import { isReviewGame } from './quizWidgetKind';
import { deriveRunState, endSessionPatch } from '@/utils/sessionLifecycle';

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

export interface QuizSessionWrite {
  patch: Record<string, unknown>;
  finalize: boolean;
}

export const AUTO_ADVANCE_DELAY_MS = 5000;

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
        autoAdvanceAt:
          session.autoProgressAt === 0
            ? null
            : (session.autoProgressAt ?? null),
      };
  }
}

export function endQuizPatch(now: number): Record<string, unknown> {
  return { ...endSessionPatch('quiz', now), revealedAnswers: deleteField() };
}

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

function podiumOn(session: QuizSessionPhaseFields): boolean {
  return session.showPodiumBetweenQuestions === true && isReviewGame(session);
}

function advanceWrite(
  session: QuizSessionPhaseFields,
  phase: QuizSessionPhase,
  now: number
): QuizSessionWrite | null {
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

function finiteIndex(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : -1;
}

export function furthestQuestionIndex(
  session: Pick<QuizSession, 'currentQuestionIndex' | 'reachedQuestionIndex'>
): number {
  return Math.max(
    finiteIndex(session.currentQuestionIndex),
    finiteIndex(session.reachedQuestionIndex)
  );
}

type ReopenFields = Pick<
  QuizSession,
  | 'currentQuestionIndex'
  | 'totalQuestions'
  | 'sessionMode'
  | 'reachedQuestionIndex'
>;

export function reopenIndexPatch(
  session: ReopenFields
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
    reachedQuestionIndex: furthestQuestionIndex(session),
  };
}

export function reopenSessionPatch(
  session: ReopenFields
): Record<string, unknown> {
  return { ...reopenIndexPatch(session), revealedAnswers: deleteField() };
}

export function sessionQuestionAt<Q extends { id: string }>(
  session: Pick<QuizSession, 'publicQuestions' | 'bankSlots'>,
  questions: readonly Q[],
  index: number
): Q | undefined {
  if (index < 0) return undefined;
  const frozen = session.publicQuestions;
  if (!frozen || frozen.length === 0 || (session.bankSlots?.length ?? 0) > 0)
    return questions[index];
  const id = frozen[index]?.id;
  return id ? questions.find((q) => q.id === id) : undefined;
}

export function sessionQuestionCount(
  session: Pick<QuizSession, 'publicQuestions' | 'bankSlots'>,
  questions: readonly unknown[]
): number {
  const frozen = session.publicQuestions;
  return frozen && frozen.length > 0 && !(session.bankSlots?.length ?? 0)
    ? frozen.length
    : questions.length;
}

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

export function sameQuizSessionPhase(
  a: QuizSessionPhase | null,
  b: QuizSessionPhase | null
): boolean {
  if (!a || !b) return a === b;
  const strip = (p: QuizSessionPhase) =>
    p.kind === 'question' ? { ...p, autoAdvanceAt: null } : p;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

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
