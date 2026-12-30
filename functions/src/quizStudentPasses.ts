import type { StudentOverride } from './studentAssignmentTargets';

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
  passes: Map<string, StudentPass | null>;
  hold: PassHold | undefined;
}

export function holdWithPasses(
  hold: PassHold | null | undefined,
  passes: ReadonlyMap<string, StudentPass | null>,
  now: number
): PassHold {
  const students: Record<string, HeldPass> = { ...(hold?.students ?? {}) };
  for (const [uid, pass] of passes) {
    if (pass && pass.until > now)
      students[uid] = {
        from: pass.from > now ? pass.from : null,
        until: pass.until,
      };
    else delete students[uid];
  }
  const untils = Object.values(students).map((p) => p.until);
  return { until: untils.length > 0 ? Math.max(...untils) : now, students };
}

export function quizPassChanges({
  prior,
  next,
  access,
  accessFrom,
  hold,
  now,
}: {
  prior: ReadonlyMap<string, StudentOverride | null>;
  next: ReadonlyMap<string, StudentOverride | null>;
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
    if (samePass(was, want)) {
      if (want && typeof access[uid] !== 'number') passes.set(uid, want);
      continue;
    }
    if (want) {
      passes.set(uid, want);
      continue;
    }
    if (was && samePass(was, current)) passes.set(uid, null);
  }
  return {
    passes,
    hold: passes.size > 0 ? holdWithPasses(hold, passes, now) : undefined,
  };
}
