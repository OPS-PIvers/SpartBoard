import { handedBack } from './studentAccess';

type Doc = Record<string, unknown>;

function num(map: unknown, uid: string): number | null {
  const v = map && typeof map === 'object' ? (map as Doc)[uid] : undefined;
  return typeof v === 'number' ? v : null;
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
  if (handedBack(session, response, uid || null, now, opts.closeAt))
    return true;
  if (!uid) return false;
  if (Array.isArray(session.reopenedFor) && session.reopenedFor.includes(uid))
    return true;
  const until = num(session.studentAccess, uid);
  const from = num(session.studentAccessFrom, uid);
  if (until === null || until <= now) return false;
  return from === null || from <= now || until > from;
}
