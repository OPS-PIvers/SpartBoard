import type { SessionContext } from './gradebook/gradeIndex';
import type { ServedModificationLevel } from './shared/quizModificationLevels';
import { asString, toMillis } from './utils/guards';

type Doc = Record<string, unknown>;

export const LEVELS_STAMPED_SINCE = Date.UTC(2026, 11, 11);

export function savedLevel(d: Doc): ServedModificationLevel | null {
  const level = d.modificationLevel;
  return level === 0 || level === 1 || level === 2 ? level : null;
}

export function attemptLevel(
  { session, quiz }: Pick<SessionContext, 'session' | 'quiz'>,
  copy: Doc,
  live: Doc
): ServedModificationLevel | null {
  if (session.sessionMode !== 'student') return 0;
  const own = savedLevel(copy);
  if (own !== null) return own;
  const stamped = savedLevel(live);
  const override =
    quiz?.modificationLevel?.(asString(copy.studentUid), {}) ?? 0;
  const paper = !!(copy.paperBatchId || live.paperBatchId);
  const maybeLate =
    toMillis(copy.submittedAt) < LEVELS_STAMPED_SINCE &&
    ((stamped ?? 0) > 0 || override > 0);
  if (stamped !== null && !paper && !maybeLate) return stamped;
  return override === 0 && !stamped ? 0 : null;
}

export function withAttemptLevel(
  ctx: Pick<SessionContext, 'session' | 'quiz'>,
  copy: Doc,
  live: Doc
): Doc {
  const level = attemptLevel(ctx, copy, live);
  return level === null ? copy : { ...copy, modificationLevel: level };
}
