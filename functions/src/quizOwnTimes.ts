import { allClassesClosed } from './heldPasses';
import {
  holdWithPasses,
  overridePass,
  type PassHold,
  type QuizPassChanges,
  type StudentPass,
} from './quizStudentPasses';
import type { StudentOverride } from './studentAssignmentTargets';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface OwnTimesMark {
  openAt: number;
  closeAt?: number;
  from?: number;
  until?: number;
}

const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

const rec = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)
    : {};

function ownTimesOf(
  override: StudentOverride | null | undefined
): { openAt: number; closeAt: number | null } | null {
  const openAt = num(override?.openAt);
  if (openAt === null) return null;
  const closeAt = num(override?.closeAt);
  return closeAt !== null && closeAt <= openAt ? null : { openAt, closeAt };
}

function passUntilClassClose(
  from: number,
  row: Record<string, unknown>,
  runCloses: readonly (number | null)[]
): number | null {
  const rowOpen = num(row.openAt);
  const rowClose = num(row.closeAt);
  const closedAt = num(row.closedAt);
  if (row.state === 'open' || row.state === 'paused') {
    const classStillGoing = rowClose === null || from < rowClose;
    if (classStillGoing && (rowOpen === null || from >= rowOpen)) return null;
  } else if (closedAt !== null && closedAt > from) return null;
  const close = [rowClose, ...runCloses].find((c) => c !== null && c > from);
  return close ?? Math.max(from + DAY_MS, rowOpen ?? 0);
}

export function ownTimesPass(
  override: StudentOverride | null | undefined,
  row: Record<string, unknown>,
  runCloses: readonly (number | null)[],
  now: number
): StudentPass | null {
  const own = ownTimesOf(override);
  if (!own) return null;
  const pass =
    own.closeAt !== null
      ? overridePass(override)
      : (() => {
          const until = passUntilClassClose(own.openAt, row, runCloses);
          return until === null ? null : { from: own.openAt, until };
        })();
  return pass && pass.until > now ? pass : null;
}

export interface OwnTimesChanges extends QuizPassChanges {
  marks: Map<string, OwnTimesMark | null>;
}

export function ownTimesChanges({
  session,
  next,
  classIdByUid,
  runCloseAt,
  now,
}: {
  session: Record<string, unknown>;
  next: ReadonlyMap<string, StudentOverride | null>;
  classIdByUid: ReadonlyMap<string, string>;
  runCloseAt: number | null;
  now: number;
}): OwnTimesChanges {
  const access = rec(session.studentAccess);
  const accessFrom = rec(session.studentAccessFrom);
  const stored = rec(session.studentOwnTimes);
  const rows = rec(session.periodAccess);
  const runCloses = [
    runCloseAt,
    session.dueLocks === true ? num(session.dueAt) : null,
  ];
  const passes = new Map<string, StudentPass | null>();
  const marks = new Map<string, OwnTimesMark | null>();
  for (const [uid, override] of next) {
    const mark = uid in stored ? rec(stored[uid]) : null;
    const until = num(access[uid]);
    const wroteThisPass =
      until !== null &&
      mark?.until === until &&
      mark.from === num(accessFrom[uid]);
    const own = ownTimesOf(override);
    if (!own) {
      if (mark) marks.set(uid, null);
      if (wroteThisPass) passes.set(uid, null);
      continue;
    }
    const sameTimes =
      mark?.openAt === own.openAt && num(mark.closeAt) === own.closeAt;
    if (sameTimes && num(mark.until) !== null) continue;
    const teacherPassRunning = until !== null && until > now && !wroteThisPass;
    const pass = teacherPassRunning
      ? null
      : ownTimesPass(
          override,
          rec(rows[classIdByUid.get(uid) ?? '']),
          runCloses,
          now
        );
    if (sameTimes && !pass) continue;
    marks.set(uid, {
      openAt: own.openAt,
      ...(own.closeAt !== null ? { closeAt: own.closeAt } : {}),
      ...pass,
    });
    if (pass) passes.set(uid, pass);
    else if (wroteThisPass) passes.set(uid, null);
  }
  const hold = (session.passHold as PassHold | null | undefined) ?? null;
  const holdsRun =
    hold !== null ||
    ([...passes.values()].some((p) => p !== null) &&
      allClassesClosed(session.periodAccess, now));
  return {
    passes,
    marks,
    hold:
      passes.size > 0 && holdsRun
        ? holdWithPasses(hold, passes, now)
        : undefined,
  };
}
