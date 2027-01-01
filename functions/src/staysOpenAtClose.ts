import { handedBack, UNLOCK_CLOCK_SLACK_MS } from './shared/studentAccess';

type Doc = Record<string, unknown>;

function num(map: unknown, uid: string): number | null {
  const v = map && typeof map === 'object' ? (map as Doc)[uid] : undefined;
  return typeof v === 'number' ? v : null;
}

function reopenedFor(session: Doc, uid: string): boolean {
  return (
    Array.isArray(session.reopenedFor) && session.reopenedFor.includes(uid)
  );
}

function reopenPassEnded(
  session: Doc,
  response: Doc,
  uid: string,
  now: number
): boolean {
  if (!uid || !reopenedFor(session, uid)) return false;
  const until = num(session.studentAccess, uid);
  if (until === null || until > now) return false;
  const unlockedAt = response.unlockedAt;
  return !(
    response.unlocked === true &&
    typeof unlockedAt === 'number' &&
    unlockedAt >= until - UNLOCK_CLOCK_SLACK_MS
  );
}

export function staysOpenAtClose(
  session: Doc,
  response: Doc,
  now: number,
  opts: { blank: boolean; closeAt?: number | null }
): boolean {
  if (opts.blank) return true;
  const uid =
    typeof response.studentUid === 'string' ? response.studentUid : '';
  if (reopenPassEnded(session, response, uid, now)) return false;
  if (handedBack(session, response, uid || null, now, opts.closeAt))
    return true;
  if (!uid) return false;
  if (reopenedFor(session, uid) && num(session.studentAccess, uid) === null)
    return true;
  const ownTimes = session.studentOwnTimes as Record<string, Doc> | undefined;
  if ((num(ownTimes?.[uid], 'openAt') ?? 0) > now) return true;
  const until = num(session.studentAccess, uid);
  const from = num(session.studentAccessFrom, uid);
  if (until === null || until <= now) return false;
  return from === null || from <= now || until > from;
}
