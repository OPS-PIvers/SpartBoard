import { allClassesClosed, classClosed } from './heldPasses';
import {
  holdWithPasses,
  overridePass,
  type PassHold,
  type QuizPassChanges,
  type StudentPass,
} from './quizStudentPasses';
import { classNeverOpened, outlastsScheduledClose } from './shared/laterCloses';
import {
  studentPassWindow,
  unionSpans,
  workedWindows,
  type TimeSpan,
} from './shared/passWindows';
import { OPENS_WITH_CLASS } from './shared/studentWindow';
import type { StudentOverride } from './studentAssignmentTargets';

const DAY_MS = 24 * 60 * 60 * 1000;

export const HANDOVER_LEAD_MS = 6 * 60 * 1000;

type Doc = Record<string, unknown>;

export interface OwnTimesRecord {
  openAt?: number;
  closeAt?: number;
  classId: string;
  from?: number;
  until?: number;
}

export interface OwnTimesChanges {
  passes: QuizPassChanges['passes'];
  hold: PassHold | null | undefined;
  opens: Map<string, number | null>;
  taken: Map<string, number | null>;
  records: Map<string, OwnTimesRecord | null>;
  letInsDone: Map<string, number>;
  worked: Map<string, TimeSpan[]>;
  checkAt: number | null;
}

export interface PassSlot {
  from: number | null;
  until: number | null;
}

export type PassMoves = ReadonlyMap<
  string,
  {
    before: PassSlot;
    after: PassSlot;
    had: TimeSpan | null;
    changedAt: number;
    ownOpenBefore: number | null;
    ownOpenAt: number | null;
  }
>;

const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

const rec = (raw: unknown): Doc =>
  typeof raw === 'object' && raw !== null ? (raw as Doc) : {};

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const markedOpen = (mark: unknown): number | null =>
  rec(mark).withClass === true ? OPENS_WITH_CLASS : num(rec(mark).openAt);

export const ownTimesMark = (openAt: number): Doc =>
  openAt === OPENS_WITH_CLASS ? { withClass: true } : { openAt };

const slotOf = (session: Doc, uid: string): PassSlot => ({
  from: num(rec(session.studentAccessFrom)[uid]),
  until: num(rec(session.studentAccess)[uid]),
});

const wrote = (stored: Doc, slot: PassSlot): boolean =>
  slot.until !== null &&
  slot.until === num(stored.until) &&
  slot.from === num(stored.from);

const upTo = (window: TimeSpan | null, end: number): TimeSpan | null =>
  window && window.from < end
    ? { from: window.from, to: Math.min(window.to, end) }
    : null;

export function passMoves(
  before: Doc | undefined,
  after: Doc,
  changedAt: number
): PassMoves {
  const was = before ?? {};
  const uids = new Set([
    ...Object.keys(rec(was.studentAccess)),
    ...Object.keys(rec(after.studentAccess)),
  ]);
  return new Map(
    [...uids]
      .map(
        (uid) =>
          [
            uid,
            {
              before: slotOf(was, uid),
              after: slotOf(after, uid),
              had: upTo(studentPassWindow(was, uid), changedAt),
              changedAt,
              ownOpenBefore: markedOpen(rec(was.studentOwnTimes)[uid]),
              ownOpenAt: markedOpen(rec(after.studentOwnTimes)[uid]),
            },
          ] as const
      )
      .filter(([, move]) => !same(move.before, move.after))
  );
}

interface OwnTimes {
  openAt: number;
  closeAt: number | null;
}

const ownOpenOf = (raw: Doc): number | null =>
  num(raw.openAt) ?? (num(raw.closeAt) === null ? null : OPENS_WITH_CLASS);

function ownTimesOf(raw: Doc): OwnTimes | null {
  const closeAt = num(raw.closeAt);
  const openAt = ownOpenOf(raw);
  if (openAt === null) return null;
  return closeAt !== null && closeAt <= openAt ? null : { openAt, closeAt };
}

function endWithoutClass(
  from: number,
  row: Doc,
  runCloses: readonly (number | null)[],
  now: number
): number | null {
  const dayLater = from + DAY_MS;
  const closedAt = row.state === 'closed' ? num(row.closedAt) : null;
  if (closedAt !== null)
    return closedAt > from
      ? null
      : (runCloses.find((c) => c !== null && c > from) ?? dayLater);
  const rowOpen = num(row.openAt);
  const started =
    row.state === 'paused' ||
    (row.state === 'open' && (rowOpen === null || rowOpen <= now));
  const closes = [
    num(row.closeAt),
    ...runCloses.filter((c) => !started || (c !== null && c > now)),
  ].filter((c) => c !== null);
  if (started && (closes.length === 0 || closes[0] > from)) return null;
  return closes.find((c) => c > from) ?? Math.max(dayLater, rowOpen ?? 0);
}

function classEnd(row: Doc, accessMode: unknown, now: number): number | null {
  if (row.state === 'paused') return null;
  const closeAt = num(row.closeAt);
  if (row.state !== 'closed') return closeAt;
  const closedAt = num(row.closedAt);
  if (closedAt === null || classNeverOpened(row, accessMode, now)) return null;
  return Math.min(closedAt, closeAt ?? closedAt);
}

function pastClassClose(
  closeAt: number,
  row: Doc,
  runCloses: readonly (number | null)[],
  accessMode: unknown,
  now: number
): StudentPass | null {
  if (!outlastsScheduledClose(closeAt, [row.closeAt, ...runCloses]))
    return null;
  const from = classEnd(row, accessMode, now);
  return from === null ? null : overridePass({ openAt: from, closeAt });
}

export function ownTimesPass(
  raw: { openAt?: unknown; closeAt?: unknown } | null | undefined,
  row: Doc | null,
  runCloses: readonly (number | null)[],
  now: number,
  accessMode?: unknown
): StudentPass | null {
  const own = ownTimesOf(rec(raw));
  if (!own || !row) return null;
  if (own.closeAt !== null)
    return own.openAt === OPENS_WITH_CLASS
      ? pastClassClose(own.closeAt, row, runCloses, accessMode, now)
      : overridePass({ openAt: own.openAt, closeAt: own.closeAt });
  const until = endWithoutClass(own.openAt, row, runCloses, now);
  return until === null ? null : { from: own.openAt, until };
}

function planner(session: Doc, runCloseAt: number | null, now: number) {
  const rows = rec(session.periodAccess);
  const hold = (session.passHold as PassHold | null | undefined) ?? null;
  const runCloses = [
    runCloseAt,
    session.dueLocks === true ? num(session.dueAt) : null,
  ];
  const passes = new Map<string, StudentPass | null>();
  const opens = new Map<string, number | null>();
  const taken = new Map<string, number | null>();
  const takenNow = rec(session.ownTimesTaken);
  const records = new Map<string, OwnTimesRecord | null>();
  const overInHold = new Map<string, null>();
  const letInsDone = new Map<string, number>();
  const worked = new Map<string, TimeSpan[]>();
  let checkAt: number | null = null;

  const setTaken = (uid: string, openAt: number | null): void => {
    if (num(takenNow[uid]) !== openAt) taken.set(uid, openAt);
  };

  const letInStart = (uid: string, was: PassSlot): number | null => {
    const letIn = rec(rec(session.studentLetIn)[uid]);
    return num(letIn.until) === was.until ? num(letIn.at) : null;
  };

  const letInOver = (uid: string, was: PassSlot, endedAt = now): void => {
    if (was.until === null || was.from !== null) return;
    if (num(rec(rec(session.studentLetIn)[uid]).until) !== was.until) return;
    letInsDone.set(uid, Math.min(was.until, endedAt));
  };

  const recordWorked = (
    uid: string,
    next: PassSlot | null,
    had = upTo(studentPassWindow(session, uid), now)
  ): void => {
    const goesOn =
      had !== null &&
      next !== null &&
      next.from !== null &&
      next.until !== null &&
      next.from <= had.from &&
      next.until >= had.to;
    if (!had || goesOn) return;
    const known = worked.get(uid) ?? workedWindows(session, uid);
    const all = unionSpans([...known, had]);
    if (!same(all, known)) worked.set(uid, all);
  };

  const replacePass = (uid: string, pass: StudentPass | null): void => {
    recordWorked(uid, pass);
    passes.set(uid, pass);
  };

  const startPass = (
    uid: string,
    openAt: number,
    window: StudentPass | null
  ): StudentPass | null => {
    if (!window || window.from > now) return window;
    const current = slotOf(session, uid);
    const unbroken =
      current.until !== null &&
      current.until >= now &&
      (current.from === null || current.from <= now);
    if (!unbroken) return { ...window, from: now };
    if (openAt === OPENS_WITH_CLASS)
      return {
        ...window,
        from:
          current.from !== null && current.from >= window.from
            ? current.from
            : now,
      };
    const since = current.from ?? letInStart(uid, current) ?? window.from;
    return { ...window, from: Math.max(window.from, since) };
  };

  const slot = (uid: string, stored: Doc) => {
    const current = slotOf(session, uid);
    const { from, until } = current;
    return {
      from,
      until,
      empty: until === null,
      ours: wrote(stored, current),
      running: until !== null && until > now,
    };
  };

  const settle = (
    uid: string,
    own: OwnTimes,
    classId: string,
    stored: Doc,
    timesChanged = false
  ): void => {
    const current = slot(uid, stored);
    const { ours } = current;
    const record: OwnTimesRecord = {
      ...(own.openAt === OPENS_WITH_CLASS ? {} : { openAt: own.openAt }),
      ...(own.closeAt !== null ? { closeAt: own.closeAt } : {}),
      classId,
    };
    const kept = ours
      ? { from: num(stored.from) ?? 0, until: num(stored.until) ?? 0 }
      : null;
    let pass = kept;
    const row = classId in rows ? rec(rows[classId]) : null;
    const want = startPass(
      uid,
      own.openAt,
      ownTimesPass(own, row, runCloses, now, session.accessMode)
    );
    const givesAccess =
      want !== null
        ? want.until > now
        : row !== null && row.state !== 'closed' && !classClosed(row, now);
    const takesOver =
      want !== null &&
      current.until !== null &&
      want.from <= now &&
      want.until > current.until &&
      current.until - now <= HANDOVER_LEAD_MS;
    const replacesLater =
      timesChanged &&
      !ours &&
      current.from !== null &&
      current.from > now &&
      givesAccess;
    const running = current.running && !takesOver && !replacesLater;
    if (!running || ours) {
      const live = want !== null && want.until > now;
      if (
        live ||
        replacesLater ||
        (ours && (running || own.closeAt === null))
      ) {
        pass = live ? want : null;
        if (replacesLater || !same(pass, kept)) replacePass(uid, pass);
        if (live && !ours) letInOver(uid, current);
      }
    }
    if (running && !ours && current.until !== null) {
      const early = current.until - HANDOVER_LEAD_MS;
      const next =
        own.openAt <= current.until && early > now ? early : current.until;
      checkAt = Math.min(checkAt ?? next, next);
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
      openAt: next.openAt ?? null,
      closeAt: next.closeAt ?? null,
      classId,
      from: next.from ?? null,
      until: next.until ?? null,
    };
    if (!same(known, wanted)) records.set(uid, next);
  };

  const runsNow = (own: OwnTimes, classId: string): boolean => {
    if (own.openAt > now) return false;
    const row = classId in rows ? rec(rows[classId]) : null;
    const want = ownTimesPass(own, row, runCloses, now, session.accessMode);
    if (own.openAt === OPENS_WITH_CLASS)
      return want !== null && want.from <= now && want.until > now;
    if (own.closeAt !== null) return own.closeAt > now;
    return want === null || want.until > now;
  };

  const newlyCleared = (
    uid: string,
    was: PassSlot,
    markKept: boolean
  ): boolean => {
    const letIn = rec(rec(session.studentLetIn)[uid]);
    return num(letIn.until) === was.until ? num(letIn.done) === null : markKept;
  };

  const clear = (uid: string, stored: Doc | null): void => {
    if (uid in rec(session.studentOwnTimes)) opens.set(uid, null);
    setTaken(uid, null);
    if (!stored) return;
    records.set(uid, null);
    if (slot(uid, stored).ours) replacePass(uid, null);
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
    const next =
      held.size > 0 && holdsRun ? holdWithPasses(hold, held, now) : undefined;
    const left = next ?? hold;
    const leftover =
      left !== null &&
      Object.keys(rec(left.students)).length === 0 &&
      !allClassesClosed(rows, now);
    return {
      passes,
      opens,
      taken,
      records,
      letInsDone,
      worked,
      checkAt,
      hold: leftover ? null : next,
    };
  };

  return {
    rows,
    slot,
    settle,
    clear,
    letInOver,
    recordWorked,
    runsNow,
    newlyCleared,
    opens,
    setTaken,
    result,
  };
}

const teacherRemovedIt = (stored: Doc, slot: { empty: boolean }): boolean =>
  slot.empty && num(stored.until) !== null;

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
    const sameTimes =
      before !== null &&
      own.openAt === ownOpenOf(before) &&
      own.closeAt === num(before.closeAt);
    if (
      sameTimes &&
      (!(uid in opensNow) || teacherRemovedIt(before, plan.slot(uid, before)))
    )
      continue;
    if (markedOpen(opensNow[uid]) !== own.openAt)
      plan.opens.set(uid, own.openAt);
    plan.setTaken(uid, null);
    const firstCloseOnly = before === null && own.openAt === OPENS_WITH_CLASS;
    plan.settle(uid, own, classId, before ?? {}, !sameTimes && !firstCloseOnly);
  }
  return plan.result();
}

export function classChangeOwnTimes({
  session,
  stored,
  runCloseAt,
  now,
  moves = new Map(),
}: {
  session: Doc;
  stored: Doc;
  runCloseAt: number | null;
  now: number;
  moves?: PassMoves;
}): OwnTimesChanges {
  const plan = planner(session, runCloseAt, now);
  const opensNow = rec(session.studentOwnTimes);
  for (const [uid, move] of moves)
    if (move.ownOpenBefore !== null)
      plan.recordWorked(uid, move.after, move.had);
  for (const [uid, raw] of Object.entries(stored)) {
    const record = rec(raw);
    const own = ownTimesOf(record);
    if (!own || typeof record.classId !== 'string') continue;
    const slot = plan.slot(uid, record);
    const move = moves.get(uid);
    if (move) plan.recordWorked(uid, move.after, move.had);
    const letInCleared =
      !!move &&
      slot.empty &&
      move.before.from === null &&
      move.before.until !== null &&
      move.after.until === null &&
      move.ownOpenBefore === own.openAt &&
      plan.newlyCleared(
        uid,
        move.before,
        markedOpen(opensNow[uid]) === own.openAt
      );
    if (letInCleared && plan.runsNow(own, record.classId)) {
      plan.letInOver(uid, move.before, move.changedAt);
      if (uid in opensNow) plan.opens.set(uid, null);
      plan.setTaken(uid, own.openAt);
      continue;
    }
    if (!(uid in opensNow)) {
      if (!letInCleared) {
        plan.setTaken(uid, own.openAt);
        continue;
      }
      plan.opens.set(uid, own.openAt);
    }
    const teacherSetTime =
      !!move &&
      move.ownOpenAt === markedOpen(opensNow[uid]) &&
      slot.from !== null &&
      !slot.ours &&
      slot.from === move.after.from &&
      slot.until === move.after.until;
    if (teacherSetTime) {
      plan.opens.set(uid, null);
      plan.setTaken(uid, own.openAt);
      continue;
    }
    plan.setTaken(uid, null);
    const givenBack =
      !!move &&
      slot.empty &&
      move.before.until !== null &&
      move.after.until === null &&
      !wrote(record, move.before);
    if (!givenBack && teacherRemovedIt(record, slot)) continue;
    if (givenBack) plan.letInOver(uid, move.before, move.changedAt);
    plan.settle(uid, own, record.classId, record);
  }
  return plan.result();
}

const hasEntries = (raw: unknown): boolean => Object.keys(rec(raw)).length > 0;

export const hasOwnTimesMark = (session: Doc | undefined): boolean =>
  hasEntries(session?.studentOwnTimes);

export const hasTakenOwnTimes = (session: Doc | undefined): boolean =>
  hasEntries(session?.ownTimesTaken);

export const canHaveOwnTimes = (session: Doc | undefined): session is Doc =>
  !!session &&
  hasEntries(session.periodAccess) &&
  session.studentTimes !== true &&
  session.status !== 'ended';

export function ownTimesChanges(
  session: Doc | undefined,
  assignment: Doc | undefined,
  now: number,
  moves?: PassMoves
): OwnTimesChanges | null {
  if (!canHaveOwnTimes(session) || !assignment) return null;
  const markMoved = [...(moves?.values() ?? [])].some(
    (move) => move.ownOpenBefore !== null
  );
  if (!markMoved && !hasEntries(assignment.ownTimesByStudentUid)) return null;
  return classChangeOwnTimes({
    session,
    stored: rec(assignment.ownTimesByStudentUid),
    runCloseAt: num(assignment.closeAt),
    now,
    moves,
  });
}
