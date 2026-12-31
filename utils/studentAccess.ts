import { ownWindowInForce } from './studentWindow';

export type DoorState = 'not-open-yet' | 'open' | 'paused' | 'closed';

export type AttemptState = 'not-started' | 'working' | 'submitted';

export type AccessReason =
  | 'open'
  | 'let-in'
  | 'ended'
  | 'run-waiting'
  | 'run-paused'
  | 'run-not-open'
  | 'run-closed'
  | 'own-not-open'
  | 'own-closed'
  | 'class-not-open'
  | 'class-paused'
  | 'class-closed'
  | 'no-class'
  | 'student-paused'
  | 'absent'
  | 'password';

export interface AccessAttempt {
  started?: boolean;
  submitted?: boolean;
  unlocked?: boolean;
  canStartAgain?: boolean;
  pausedAt?: number | null;
}

export interface StudentAccessInput {
  session: Record<string, unknown>;
  uid: string | null;
  classKeys: readonly string[];
  own?: { openAt?: unknown; closeAt?: unknown } | null;
  attempt?: AccessAttempt | null;
  now: number;
}

export interface StudentAccess {
  door: DoorState;
  reason: AccessReason;
  attempt: AttemptState;
  canWork: boolean;
  nextChangeAt: number | null;
}

const numOf = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

const recOf = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)
    : {};

export function passRunning(
  session: Record<string, unknown>,
  uid: string | null,
  now: number
): boolean {
  if (!uid) return false;
  const until = numOf(recOf(session.studentAccess)[uid]);
  if (until === null || until <= now) return false;
  const from = numOf(recOf(session.studentAccessFrom)[uid]);
  return from === null || from <= now;
}

export const UNLOCK_CLOCK_SLACK_MS = 30_000;

export function handedBack(
  session: Record<string, unknown>,
  response: Record<string, unknown>,
  uid: string | null,
  now: number,
  closeAt?: number | null
): boolean {
  if (response.unlocked !== true) return false;
  if (response.unlockKind === 'reopen') return true;
  if (passRunning(session, uid, now)) return true;
  const unlockedAt = numOf(response.unlockedAt);
  return (
    unlockedAt !== null &&
    typeof closeAt === 'number' &&
    unlockedAt >= closeAt - UNLOCK_CLOCK_SLACK_MS
  );
}

export function needsPasswordFor(
  session: Record<string, unknown>,
  uid: string | null
): boolean {
  if (!uid) return false;
  const required =
    session.passwordAll === true || uid in recOf(session.passwordStudents);
  return required && !(uid in recOf(session.passwordPassed));
}

function runCloseAt(session: Record<string, unknown>): number | null {
  const bound = numOf(session.closeAt);
  const marker = session.studentWindows;
  if (typeof marker !== 'object' || marker === null) return bound;
  const m = marker as Record<string, unknown>;
  return numOf(m.closeAt) === bound ? numOf(m.classCloseAt) : bound;
}

type RowState = 'open' | 'not-open' | 'paused' | 'closed';

function rowState(row: Record<string, unknown>, now: number): RowState {
  if (row.state === 'paused') return 'paused';
  if (row.state === 'closed') return 'closed';
  const openAt = numOf(row.openAt);
  if (openAt !== null && now < openAt) return 'not-open';
  const closeAt = numOf(row.closeAt);
  if (closeAt !== null && now >= closeAt) return 'closed';
  return 'open';
}

const ROW_RANK: Record<RowState, number> = {
  open: 0,
  'not-open': 1,
  paused: 2,
  closed: 3,
};

function classGate(
  session: Record<string, unknown>,
  keys: readonly string[],
  now: number
): RowState | 'none' | null {
  const pa = session.periodAccess;
  if (typeof pa !== 'object' || pa === null) return null;
  let best: RowState | 'none' = 'none';
  for (const k of keys) {
    const row = (pa as Record<string, unknown>)[k];
    if (typeof row !== 'object' || row === null) continue;
    const s = rowState(row as Record<string, unknown>, now);
    if (best === 'none' || ROW_RANK[s] < ROW_RANK[best]) best = s;
  }
  return best;
}

function ownOpenAt(input: StudentAccessInput): number | null {
  const { session, uid, own } = input;
  const ownTimes = uid ? recOf(recOf(session.studentOwnTimes)[uid]) : {};
  const marked = numOf(ownTimes.openAt);
  return numOf(own?.openAt) ?? (marked === 0 ? null : marked);
}

function nextEdge(input: StudentAccessInput): number | null {
  const { session, uid, classKeys, own, now } = input;
  const times: unknown[] = [
    session.openAt,
    runCloseAt(session),
    ownOpenAt(input),
    own?.closeAt,
  ];
  const pa = recOf(session.periodAccess);
  for (const k of classKeys) {
    const row = recOf(pa[k]);
    times.push(row.openAt, row.closeAt);
  }
  if (uid) {
    times.push(
      recOf(session.studentAccess)[uid],
      recOf(session.studentAccessFrom)[uid],
      recOf(session.absentUntil)[uid]
    );
  }
  let next: number | null = null;
  for (const t of times) {
    const n = numOf(t);
    if (n !== null && n > now && (next === null || n < next)) next = n;
  }
  return next;
}

function attemptOf(a: AccessAttempt | null | undefined): AttemptState {
  if (!a) return 'not-started';
  if (a.submitted && !a.unlocked) return 'submitted';
  return a.started || a.unlocked ? 'working' : 'not-started';
}

function doorOf(
  input: StudentAccessInput,
  attempt: AttemptState
): { door: DoorState; reason: AccessReason } {
  const { session, uid, classKeys, own, now } = input;
  const a = input.attempt;
  if (session.status === 'ended') return { door: 'closed', reason: 'ended' };
  if (session.status === 'paused')
    return { door: 'paused', reason: 'run-paused' };
  if (
    numOf(a?.pausedAt) !== null ||
    (uid !== null && numOf(recOf(session.pausedStudents)[uid]) !== null)
  )
    return { door: 'paused', reason: 'student-paused' };
  const letIn = passRunning(session, uid, now);
  const absentUntil = uid ? numOf(recOf(session.absentUntil)[uid]) : null;
  if (
    attempt === 'not-started' &&
    !letIn &&
    absentUntil !== null &&
    absentUntil > now
  )
    return { door: 'paused', reason: 'absent' };
  if (needsPasswordFor(session, uid))
    return { door: 'not-open-yet', reason: 'password' };
  if (letIn) return { door: 'open', reason: 'let-in' };
  const ownOpen = ownOpenAt(input);
  const runOpen = numOf(session.openAt);
  if (ownOpen !== null && now < ownOpen)
    return { door: 'not-open-yet', reason: 'own-not-open' };
  if (ownOpen === null && runOpen !== null && now < runOpen)
    return { door: 'not-open-yet', reason: 'run-not-open' };
  const ownClose = numOf(own?.closeAt);
  const unlocked = a?.unlocked === true && attempt === 'working';
  if (!unlocked) {
    if (ownClose !== null && now >= ownClose)
      return { door: 'closed', reason: 'own-closed' };
    const runClose = runCloseAt(session);
    if (ownClose === null && runClose !== null && now >= runClose)
      return { door: 'closed', reason: 'run-closed' };
  }
  const gate = classGate(session, classKeys, now);
  if (gate === 'none') return { door: 'closed', reason: 'no-class' };
  if (gate === 'not-open')
    return { door: 'not-open-yet', reason: 'class-not-open' };
  if (gate === 'paused') return { door: 'paused', reason: 'class-paused' };
  if (gate === 'closed') return { door: 'closed', reason: 'class-closed' };
  if (session.status === 'waiting')
    return { door: 'not-open-yet', reason: 'run-waiting' };
  return { door: 'open', reason: 'open' };
}

export function studentAccess(raw: StudentAccessInput): StudentAccess {
  const input = {
    ...raw,
    own: ownWindowInForce(raw.session, raw.uid, raw.own),
  };
  const attempt = attemptOf(input.attempt);
  const { door, reason } = doorOf(input, attempt);
  const canWork =
    door === 'open' &&
    (attempt !== 'submitted' || input.attempt?.canStartAgain === true);
  return { door, reason, attempt, canWork, nextChangeAt: nextEdge(input) };
}
