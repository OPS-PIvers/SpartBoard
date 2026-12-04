import type { StudentOverride } from './studentAssignmentTargets';

/** One student's quiz pass, the same `studentAccessFrom` / `studentAccess` pair the monitor's Schedule for later writes. */
export interface StudentPass {
  from: number;
  until: number;
}

interface HeldPass {
  from: number | null;
  until: number;
}

export interface PassHold {
  until: number;
  students: Record<string, HeldPass>;
}

/** The pass a student's own Opens and Closes stand for; a close-only shift is no pass. */
export function overridePass(
  override: StudentOverride | null | undefined
): StudentPass | null {
  const from = override?.openAt;
  const until = override?.closeAt;
  if (typeof from !== 'number' || !Number.isFinite(from)) return null;
  if (typeof until !== 'number' || !Number.isFinite(until)) return null;
  return until > from ? { from, until } : null;
}

const samePass = (a: StudentPass | null, b: StudentPass | null): boolean =>
  a?.from === b?.from && a?.until === b?.until;

export interface QuizPassChanges {
  /** `studentAccess` / `studentAccessFrom` writes by uid; null deletes both. */
  passes: Map<string, StudentPass | null>;
  /** The run's hold after the changes, or undefined when it is unchanged. */
  hold: PassHold | undefined;
}

/** Pass writes for the students whose own Opens and Closes changed; a pass the teacher set elsewhere is never removed. */
export function quizPassChanges({
  prior,
  next,
  access,
  accessFrom,
  hold,
  now,
}: {
  /** Each changed uid's override before this call. */
  prior: ReadonlyMap<string, StudentOverride | null>;
  /** Each changed uid's override after this call; null for a student no longer targeted. */
  next: ReadonlyMap<string, StudentOverride | null>;
  /** The session's `studentAccess` and `studentAccessFrom`. */
  access: Record<string, unknown>;
  accessFrom: Record<string, unknown>;
  hold: PassHold | null | undefined;
  now: number;
}): QuizPassChanges {
  const passes = new Map<string, StudentPass | null>();
  for (const [uid, after] of next) {
    const was = overridePass(prior.get(uid));
    const want = overridePass(after);
    const current =
      typeof access[uid] === 'number' && typeof accessFrom[uid] === 'number'
        ? { from: accessFrom[uid], until: access[uid] }
        : null;
    // An unchanged time is rewritten only when its pass is missing, so a retry recovers and a Let in stays.
    if (samePass(was, want)) {
      if (want && typeof access[uid] !== 'number') passes.set(uid, want);
      continue;
    }
    if (want) {
      passes.set(uid, want);
      continue;
    }
    // Only the pass this window wrote goes; a Let in or Schedule for later stays.
    if (was && samePass(was, current)) passes.set(uid, null);
  }
  if (passes.size === 0) return { passes, hold: undefined };
  const students: Record<string, HeldPass> = { ...(hold?.students ?? {}) };
  for (const [uid, pass] of passes) {
    if (pass)
      students[uid] = {
        from: pass.from > now ? pass.from : null,
        until: pass.until,
      };
    else delete students[uid];
  }
  const untils = Object.values(students).map((p) => p.until);
  // With no pass left the hold ends now, so the hourly sweep ends a run whose classes all closed.
  return {
    passes,
    hold: { until: untils.length > 0 ? Math.max(...untils) : now, students },
  };
}
