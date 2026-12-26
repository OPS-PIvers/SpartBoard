import { invalid as bad } from './utils/invalid';

export type LiveEvent =
  | { type: 'start' }
  | { type: 'open'; questionId: string; playheadSeconds: number }
  | { type: 'resume'; playheadSeconds: number }
  | { type: 'showResults'; shown: boolean }
  | { type: 'reveal'; revealed: boolean; correctAnswer?: string | null }
  | { type: 'skip'; questionIds: string[]; playheadSeconds: number }
  | { type: 'end'; playheadSeconds: number };

export interface LiveFieldOps {
  arrayUnion: (...values: string[]) => unknown;
  arrayRemove: (...values: string[]) => unknown;
}

const MAX_SKIPPED = 200;

function playhead(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    bad('playheadSeconds must be a number of seconds.');
  }
  return value;
}

function questionId(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) {
    bad('questionId is not a question id.');
  }
  return value;
}

function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') bad(`${field} must be true or false.`);
  return value;
}

export function parseLiveEvent(raw: unknown): LiveEvent {
  if (!raw || typeof raw !== 'object') bad('event is required.');
  const event = raw as Record<string, unknown>;
  switch (event.type) {
    case 'start':
      return { type: 'start' };
    case 'open':
      return {
        type: 'open',
        questionId: questionId(event.questionId),
        playheadSeconds: playhead(event.playheadSeconds),
      };
    case 'resume':
      return {
        type: 'resume',
        playheadSeconds: playhead(event.playheadSeconds),
      };
    case 'showResults':
      return { type: 'showResults', shown: flag(event.shown, 'shown') };
    case 'reveal':
      return { type: 'reveal', revealed: flag(event.revealed, 'revealed') };
    case 'skip': {
      if (
        !Array.isArray(event.questionIds) ||
        event.questionIds.length > MAX_SKIPPED
      ) {
        bad('questionIds must be a list of question ids.');
      }
      return {
        type: 'skip',
        questionIds: event.questionIds.map(questionId),
        playheadSeconds: playhead(event.playheadSeconds),
      };
    }
    case 'end':
      return { type: 'end', playheadSeconds: playhead(event.playheadSeconds) };
    default:
      bad('That is not a live step.');
  }
}

export interface LiveKeyQuestion {
  id?: unknown;
  correctAnswer?: unknown;
}

export function resolveLiveEvent(
  event: LiveEvent,
  keyQuestions: unknown,
  currentQuestionId: unknown
): LiveEvent {
  const key = Array.isArray(keyQuestions)
    ? (keyQuestions as LiveKeyQuestion[]).filter(
        (q) => !!q && typeof q === 'object' && typeof q.id === 'string'
      )
    : [];
  const ids = new Set(key.map((q) => q.id as string));
  if (event.type === 'open' && !ids.has(event.questionId)) {
    bad('That question is not in this activity.');
  }
  if (event.type === 'skip' && event.questionIds.some((id) => !ids.has(id))) {
    bad('That question is not in this activity.');
  }
  if (event.type !== 'reveal') return event;
  const current =
    typeof currentQuestionId === 'string'
      ? key.find((q) => q.id === currentQuestionId)
      : undefined;
  const answer = current?.correctAnswer;
  return {
    type: 'reveal',
    revealed: event.revealed,
    correctAnswer: typeof answer === 'string' ? answer : null,
  };
}

export function liveEventPatch(
  event: LiveEvent,
  now: number,
  ops: LiveFieldOps
): Record<string, unknown> | null {
  const stamp = (
    patch: Record<string, unknown>,
    playheadSeconds?: number
  ): Record<string, unknown> => ({
    ...patch,
    'live.updatedAt': now,
    ...(playheadSeconds !== undefined
      ? { 'live.playheadSeconds': Math.max(0, playheadSeconds) }
      : {}),
  });
  switch (event.type) {
    case 'start':
      return stamp({ status: 'active' });
    case 'open':
      return stamp(
        {
          'live.currentQuestionId': event.questionId,
          'live.questionPhase': 'open',
          'live.resultsShown': false,
          'live.answerRevealed': false,
          'live.revealedAnswer': null,
          'live.askedQuestionIds': ops.arrayUnion(event.questionId),
          'live.skippedQuestionIds': ops.arrayRemove(event.questionId),
        },
        event.playheadSeconds
      );
    case 'resume':
      return stamp(
        {
          'live.currentQuestionId': null,
          'live.questionPhase': 'closed',
          'live.revealedAnswer': null,
        },
        event.playheadSeconds
      );
    case 'showResults':
      return stamp({ 'live.resultsShown': event.shown });
    case 'reveal':
      return stamp({
        'live.answerRevealed': event.revealed,
        'live.revealedAnswer': event.revealed
          ? (event.correctAnswer ?? null)
          : null,
      });
    case 'skip':
      if (event.questionIds.length === 0) return null;
      return stamp(
        { 'live.skippedQuestionIds': ops.arrayUnion(...event.questionIds) },
        event.playheadSeconds
      );
    case 'end':
      return stamp(
        {
          status: 'ended',
          endedAt: now,
          'live.currentQuestionId': null,
          'live.questionPhase': 'closed',
        },
        event.playheadSeconds
      );
  }
}
