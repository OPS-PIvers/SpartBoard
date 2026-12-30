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

type Doc = Record<string, unknown>;

export interface OwnTimesRecord {
  openAt: number;
  closeAt?: number;
  classId: string;
  from?: number;
  until?: number;
}

export interface OwnTimesChanges extends QuizPassChanges {
  opens: Map<string, number | null>;
  records: Map<string, OwnTimesRecord | null>;
}

const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

const rec = (raw: unknown): Doc =>
  typeof raw === 'object' && raw !== null ? (raw as Doc) : {};

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

interface OwnTimes {
  openAt: number;
  closeAt: number | null;
}

function ownTimesOf(raw: Doc): OwnTimes | null {
  const openAt = num(raw.openAt);
  if (openAt === null) return null;
  const closeAt = num(raw.closeAt);
  return closeAt !== null && closeAt <= openAt ? null : { openAt, closeAt };
}

function classEndFor(
  from: number,
  row: Doc,
  runCloses: readonly (number | null)[]
): number {
  const closedAt = row.state === 'closed' ? num(row.closedAt) : null;
  if (closedAt !== null && closedAt > from) return closedAt;
  const rowClose = closedAt === null ? num(row.closeAt) : null;
  const rowOpen = closedAt === null ? num(row.openAt) : null;
  const close = [rowClose, ...runCloses].find((c) => c !== null && c > from);
  return close ?? Math.max(from + DAY_MS, rowOpen ?? 0);
}

export function ownTimesPass(
  raw: { openAt?: unknown; closeAt?: unknown } | null | undefined,
  row: Doc | null,
  runCloses: readonly (number | null)[]
): StudentPass | null {
  const own = ownTimesOf(rec(raw));
  if (!own || !row) return null;
  if (own.closeAt !== null)
    return overridePass({ openAt: own.openAt, closeAt: own.closeAt });
  return { from: own.openAt, until: classEndFor(own.openAt, row, runCloses) };
}

function planner(session: Doc, runCloseAt: number | null, now: number) {
  const access = rec(session.studentAccess);
  const accessFrom = rec(session.studentAccessFrom);
  const rows = rec(session.periodAccess);
  const hold = (session.passHold as PassHold | null | undefined) ?? null;
  const runCloses = [
    runCloseAt,
    session.dueLocks === true ? num(session.dueAt) : null,
  ];
  const passes = new Map<string, StudentPass | null>();
  const opens = new Map<string, number | null>();
  const records = new Map<string, OwnTimesRecord | null>();
  const overInHold = new Map<string, null>();

  const slot = (uid: string, stored: Doc) => {
    const until = num(access[uid]);
    const ours =
      until !== null &&
      until === num(stored.until) &&
      num(accessFrom[uid]) === num(stored.from);
    return {
      empty: until === null,
      ours,
      running: until !== null && until > now,
    };
  };

  const settle = (
    uid: string,
    own: OwnTimes,
    classId: string,
    stored: Doc
  ): void => {
    const { ours, running } = slot(uid, stored);
    const record: OwnTimesRecord = {
      openAt: own.openAt,
      ...(own.closeAt !== null ? { closeAt: own.closeAt } : {}),
      classId,
    };
    const kept = ours
      ? { from: num(stored.from) ?? 0, until: num(stored.until) ?? 0 }
      : null;
    let pass = kept;
    if (!running || ours) {
      const want = ownTimesPass(
        own,
        classId in rows ? rec(rows[classId]) : null,
        runCloses
      );
      const live = want !== null && want.until > now;
      if (live || (ours && running)) {
        pass = want;
        if (!same(want, kept)) passes.set(uid, want);
      }
    }
    if (!pass || pass.until <= now) {
      const held = num(rec(rec(hold?.students)[uid]).until);
      if ((!running || ours) && held !== null) overInHold.set(uid, null);
    }
    const next = { ...record, ...pass };
    const known = {
      openAt: num(stored.openAt),
      closeAt: num(stored.closeAt),
      classId: stored.classId,
      from: num(stored.from),
      until: num(stored.until),
    };
    const wanted = {
      openAt: next.openAt,
      closeAt: next.closeAt ?? null,
      classId,
      from: next.from ?? null,
      until: next.until ?? null,
    };
    if (!same(known, wanted)) records.set(uid, next);
  };

  const clear = (uid: string, stored: Doc | null): void => {
    if (uid in rec(session.studentOwnTimes)) opens.set(uid, null);
    if (!stored) return;
    records.set(uid, null);
    if (slot(uid, stored).ours) passes.set(uid, null);
  };

  const result = (): OwnTimesChanges => {
    const held = new Map<string, StudentPass | null>([
      ...overInHold,
      ...passes,
    ]);
    const holdsRun =
      hold !== null ||
      ([...passes.values()].some((p) => p !== null && p.until > now) &&
        allClassesClosed(rows, now));
    return {
      passes,
      opens,
      records,
      hold:
        held.size > 0 && holdsRun ? holdWithPasses(hold, held, now) : undefined,
    };
  };

  return { rows, slot, settle, clear, opens, result };
}

export function savedOwnTimes({
  session,
  stored,
  next,
  classIdByUid,
  runCloseAt,
  now,
}: {
  session: Doc;
  stored: Doc;
  next: ReadonlyMap<string, StudentOverride | null>;
  classIdByUid: ReadonlyMap<string, string>;
  runCloseAt: number | null;
  now: number;
}): OwnTimesChanges {
  const plan = planner(session, runCloseAt, now);
  const opensNow = rec(session.studentOwnTimes);
  for (const [uid, override] of next) {
    const before = uid in stored ? rec(stored[uid]) : null;
    const own = ownTimesOf(rec(override));
    const classId = classIdByUid.get(uid) ?? '';
    if (!own || !(classId in plan.rows)) {
      plan.clear(uid, before);
      continue;
    }
    if (num(rec(opensNow[uid]).openAt) !== own.openAt)
      plan.opens.set(uid, own.openAt);
    plan.settle(uid, own, classId, before ?? {});
  }
  return plan.result();
}

export function classChangeOwnTimes({
  session,
  stored,
  runCloseAt,
  now,
}: {
  session: Doc;
  stored: Doc;
  runCloseAt: number | null;
  now: number;
}): OwnTimesChanges {
  const plan = planner(session, runCloseAt, now);
  const opensNow = rec(session.studentOwnTimes);
  for (const [uid, raw] of Object.entries(stored)) {
    const record = rec(raw);
    const own = ownTimesOf(record);
    if (!own || own.closeAt !== null || !(uid in opensNow)) continue;
    const teacherRemovedIt =
      num(record.until) !== null && plan.slot(uid, record).empty;
    if (teacherRemovedIt || typeof record.classId !== 'string') continue;
    plan.settle(uid, own, record.classId, record);
  }
  return plan.result();
}
