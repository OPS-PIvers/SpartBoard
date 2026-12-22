import type {
  GameClockStamp,
  QuizGameState,
  QuizSession,
  QuizSessionSection,
} from '@/types';
import { groupPartUnits } from '@/utils/quizPartGroups';
import { seededShuffle } from '@/utils/quizShuffle';
import { sectionOfQuestion } from '@/utils/quizSections';

export function gameStampMillis(
  value: GameClockStamp | null | undefined
): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return null;
}

export type GameClockPhase = 'waiting' | 'running' | 'paused' | 'over';

export interface GameClock {
  phase: GameClockPhase;
  remainingMs: number;
}

export function readGameClock(
  session: Pick<
    QuizSession,
    'status' | 'gameEndsAt' | 'gamePausedAt' | 'gameDurationMs'
  >,
  nowMs: number
): GameClock {
  if (session.status === 'ended') return { phase: 'over', remainingMs: 0 };
  const endsAt = gameStampMillis(session.gameEndsAt);
  if (endsAt === null)
    return { phase: 'waiting', remainingMs: session.gameDurationMs ?? 0 };
  const pausedAt = gameStampMillis(session.gamePausedAt);
  if (pausedAt !== null)
    return { phase: 'paused', remainingMs: Math.max(0, endsAt - pausedAt) };
  const remainingMs = endsAt - nowMs;
  if (remainingMs <= 0) return { phase: 'over', remainingMs: 0 };
  return { phase: 'running', remainingMs };
}

export function formatGameClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export const EMPTY_GAME_STATE: QuizGameState = {
  points: 0,
  streak: 0,
  answered: 0,
  correct: 0,
  firstTry: {},
  lastCorrect: {},
  last: null,
};

export function gamePlayOrder(
  passOneIds: readonly string[],
  sections: readonly QuizSessionSection[] | undefined,
  picks: Readonly<Record<string, readonly string[]>>
): string[] {
  return passOneIds.filter((id) => {
    const section = sectionOfQuestion(sections, id);
    const picked = section ? picks[section.id] : undefined;
    return !picked || picked.includes(id);
  });
}

export function avoidBackToBack(
  ids: readonly string[],
  lastId: string | null
): string[] {
  const remaining = [...ids];
  const out: string[] = [];
  let prev = lastId;
  while (remaining.length > 0) {
    const index = remaining.findIndex((id) => id !== prev);
    if (index === -1) break;
    const [id] = remaining.splice(index, 1);
    out.push(id);
    prev = id;
  }
  return out;
}

export function buildRepeatCycle(
  order: readonly string[],
  game: Pick<QuizGameState, 'lastCorrect'>,
  lastId: string | null,
  seed: string,
  partGroupOf?: ReadonlyMap<string, string>
): string[] {
  const missed = order.filter((id) => game.lastCorrect[id] === false);
  return avoidBackToBack(
    [
      ...seededShuffle(missed, `${seed}:missed`),
      ...seededShuffle(
        groupPartUnits(
          order.map((id) => ({ id, partGroup: partGroupOf?.get(id) }))
        ),
        `${seed}:all`
      )
        .flat()
        .map((q) => q.id),
    ],
    lastId
  );
}

export interface GameStep {
  questionId: string | null;
  queue: string[];
  cycles: number;
}

export function nextGameQuestion(
  order: readonly string[],
  game: Pick<QuizGameState, 'firstTry' | 'lastCorrect' | 'last'>,
  queue: readonly string[],
  cycles: number,
  seed: string,
  partGroupOf?: ReadonlyMap<string, string>
): GameStep {
  const unseen = order.find((id) => !(id in game.firstTry));
  if (unseen) return { questionId: unseen, queue: [...queue], cycles };
  const lastId = game.last?.questionId ?? null;
  const playable = new Set(order);
  let pending = avoidBackToBack(
    queue.filter((id) => playable.has(id)),
    lastId
  );
  let built = cycles;
  if (pending.length === 0) {
    built += 1;
    pending = buildRepeatCycle(
      order,
      game,
      lastId,
      `${seed}:cycle-${built}`,
      partGroupOf
    );
  }
  const [questionId, ...rest] = pending;
  return { questionId: questionId ?? null, queue: rest, cycles: built };
}

export function findMyGameRank(
  entries: QuizSession['liveLeaderboard'],
  me: { pin?: string; studentUid?: string }
): { rank: number; score: number; of: number } | null {
  if (!entries?.length) return null;
  const mine = entries.find(
    (entry) =>
      (!!me.pin && entry.pin === me.pin) ||
      (!!me.studentUid && entry.studentUid === me.studentUid)
  );
  return mine
    ? { rank: mine.rank, score: mine.score, of: entries.length }
    : null;
}

export function startGamePatch(
  session: Pick<QuizSession, 'gameDurationMs'>,
  nowMs: number,
  fallbackMs: number
): { status: 'active'; startedAt: number; gameEndsAt: number } {
  return {
    status: 'active',
    startedAt: nowMs,
    gameEndsAt: nowMs + (session.gameDurationMs ?? fallbackMs),
  };
}

export function resumedEndsAt(
  session: Pick<QuizSession, 'gameEndsAt' | 'gamePausedAt'>,
  nowMs: number
): number | null {
  const endsAt = gameStampMillis(session.gameEndsAt);
  if (endsAt === null) return null;
  const pausedAt = gameStampMillis(session.gamePausedAt);
  return pausedAt === null ? endsAt : endsAt + Math.max(0, nowMs - pausedAt);
}

export function addGameTimePatch(
  session: Pick<
    QuizSession,
    'gameEndsAt' | 'gamePausedAt' | 'gameAddedMs' | 'status'
  >,
  nowMs: number,
  addMs = 60_000
): { gameEndsAt: number; gameAddedMs: number } | null {
  const endsAt = gameStampMillis(session.gameEndsAt);
  if (endsAt === null || session.status === 'ended') return null;
  const paused = gameStampMillis(session.gamePausedAt) !== null;
  const base = !paused && endsAt < nowMs ? nowMs : endsAt;
  return {
    gameEndsAt: base + addMs,
    gameAddedMs: (session.gameAddedMs ?? 0) + addMs,
  };
}

export function gameDisplayPoints(points: number): number {
  return Math.round(points * 100);
}

export const GAME_ACTIVE_WINDOW_MS = 30_000;

export interface GameBoardStats {
  joined: number;
  active: number;
  firstTryPct: number | null;
}

export function summarizeGameBoard(
  responses: readonly {
    status?: string;
    game?: Pick<QuizGameState, 'firstTry' | 'last'>;
  }[],
  nowMs: number
): GameBoardStats {
  let active = 0;
  let tries = 0;
  let right = 0;
  for (const response of responses) {
    const game = response.game;
    if (!game) continue;
    if (
      response.status !== 'completed' &&
      game.last &&
      nowMs - game.last.at <= GAME_ACTIVE_WINDOW_MS
    )
      active += 1;
    for (const ok of Object.values(game.firstTry)) {
      tries += 1;
      if (ok) right += 1;
    }
  }
  return {
    joined: responses.length,
    active,
    firstTryPct: tries > 0 ? Math.round((right / tries) * 100) : null,
  };
}
