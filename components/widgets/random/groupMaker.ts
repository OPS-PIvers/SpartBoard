import { Student, RandomGroup } from '@/types';
import { shuffleArray } from '@/utils/randomHelpers';

export interface GroupMakerResult {
  groups: RandomGroup[];
  unsatisfied: number;
}

export const safeSize = (groupSize: number): number =>
  Number.isFinite(groupSize) ? Math.max(1, Math.floor(groupSize)) : 1;

function conflictsWithBucket(
  student: Student,
  restricted: ReadonlySet<string>,
  bucket: Student[]
): boolean {
  return bucket.some(
    (m) =>
      restricted.has(m.id) ||
      (m.restrictedStudentIds ?? []).includes(student.id)
  );
}

export function makeRestrictedGroups(
  students: Student[],
  groupSize: number
): GroupMakerResult {
  if (students.length === 0) return { groups: [], unsatisfied: 0 };
  const size = safeSize(groupSize);
  const numGroups = Math.ceil(students.length / size);
  const buckets: Student[][] = Array.from({ length: numGroups }, () => []);
  const shuffled = shuffleArray(students);
  let unsatisfied = 0;

  for (const student of shuffled) {
    const restricted = new Set(student.restrictedStudentIds ?? []);
    const open = buckets.filter((b) => b.length < size);

    const safe = open.filter(
      (b) => !conflictsWithBucket(student, restricted, b)
    );

    const pool = safe.length > 0 ? safe : open;
    if (safe.length === 0) unsatisfied++;
    pool.sort((a, b) => a.length - b.length);
    pool[0].push(student);
  }

  return {
    groups: buckets.map((b) => ({
      id: crypto.randomUUID(),
      names: b.map((s) => `${s.firstName} ${s.lastName}`.trim()),
      studentIds: b.map((s) => s.id),
    })),
    unsatisfied,
  };
}

export function makeJigsawExpertGroups(
  homeGroups: RandomGroup[],
  numExpertGroups: number
): RandomGroup[] {
  if (homeGroups.length === 0) return [];
  const safeK = Number.isFinite(numExpertGroups) ? numExpertGroups : 1;
  const k = Math.max(1, Math.floor(safeK));

  const buckets: string[][] = Array.from({ length: k }, () => []);
  let offset = 0;
  for (const home of homeGroups) {
    for (let i = 0; i < home.names.length; i++) {
      buckets[(i + offset) % k].push(home.names[i]);
    }
    offset = (offset + 1) % k;
  }

  const expertGroups: RandomGroup[] = buckets
    .filter((names) => names.length > 0)
    .map((names) => ({ id: crypto.randomUUID(), names }));

  const balanced = expertGroups.filter((g) => g.names.length > 1);
  const orphans = expertGroups.filter((g) => g.names.length === 1);
  if (balanced.length === 0 || orphans.length === 0) return expertGroups;

  for (const orphan of orphans) {
    balanced.sort((a, b) => a.names.length - b.names.length);
    balanced[0].names.push(...orphan.names);
  }
  return balanced;
}

export function makeNameGroups(
  names: string[],
  groupSize: number
): RandomGroup[] {
  if (names.length === 0) return [];
  const size = safeSize(groupSize);
  const shuffled = shuffleArray(names);
  const groups: RandomGroup[] = [];
  for (let i = 0; i < shuffled.length; i += size) {
    groups.push({
      id: crypto.randomUUID(),
      names: shuffled.slice(i, i + size),
    });
  }
  return groups;
}

export function makeNameGroupsByCount(
  names: string[],
  numGroups: number
): RandomGroup[] {
  if (names.length === 0) return [];
  const safeK = Number.isFinite(numGroups) ? numGroups : 1;
  const k = Math.max(1, Math.min(names.length, Math.floor(safeK)));
  const buckets: string[][] = Array.from({ length: k }, () => []);
  const shuffled = shuffleArray(names);
  shuffled.forEach((name, i) => {
    buckets[i % k].push(name);
  });
  return buckets.map((b) => ({
    id: crypto.randomUUID(),
    names: b,
  }));
}

export function makeRestrictedGroupsByCount(
  students: Student[],
  numGroups: number
): GroupMakerResult {
  if (students.length === 0) return { groups: [], unsatisfied: 0 };
  const safeK = Number.isFinite(numGroups) ? numGroups : 1;
  const k = Math.max(1, Math.min(students.length, Math.floor(safeK)));
  const buckets: Student[][] = Array.from({ length: k }, () => []);
  const shuffled = shuffleArray(students);
  let unsatisfied = 0;

  for (const student of shuffled) {
    const restricted = new Set(student.restrictedStudentIds ?? []);
    const safe = buckets.filter(
      (b) => !conflictsWithBucket(student, restricted, b)
    );
    const pool = safe.length > 0 ? safe : buckets;
    if (safe.length === 0) unsatisfied++;
    pool.sort((a, b) => a.length - b.length);
    pool[0].push(student);
  }

  return {
    groups: buckets.map((b) => ({
      id: crypto.randomUUID(),
      names: b.map((s) => `${s.firstName} ${s.lastName}`.trim()),
      studentIds: b.map((s) => s.id),
    })),
    unsatisfied,
  };
}

export interface LockedCohortOptions {
  students: Student[];
  lockedCohorts: string[][];
  numGroups?: number;
  groupSize?: number;
}

export interface LockedCohortResult extends GroupMakerResult {
  lockConflicts: number;
}

export function makeGroupsWithLockedCohorts({
  students,
  lockedCohorts,
  numGroups,
  groupSize,
}: LockedCohortOptions): LockedCohortResult {
  if (students.length === 0) {
    return { groups: [], unsatisfied: 0, lockConflicts: 0 };
  }

  const byId = new Map(students.map((s) => [s.id, s]));
  const claimed = new Set<string>();
  const cohorts: Student[][] = [];
  let lockConflicts = 0;

  for (const ids of lockedCohorts) {
    const members: Student[] = [];
    for (const id of ids) {
      const student = byId.get(id);
      if (!student || claimed.has(id)) continue;
      claimed.add(id);
      members.push(student);
    }
    if (members.length === 0) continue;
    const conflicted = members.some((m) =>
      conflictsWithBucket(
        m,
        new Set(m.restrictedStudentIds ?? []),
        members.filter((o) => o.id !== m.id)
      )
    );
    if (conflicted) lockConflicts++;
    cohorts.push(members);
  }

  const remainder = students.filter((s) => !claimed.has(s.id));
  let rest: GroupMakerResult = { groups: [], unsatisfied: 0 };
  if (remainder.length > 0) {
    if (numGroups !== undefined) {
      const safeK = Number.isFinite(numGroups) ? Math.floor(numGroups) : 1;
      rest = makeRestrictedGroupsByCount(
        remainder,
        Math.max(1, safeK - cohorts.length)
      );
    } else {
      rest = makeRestrictedGroups(remainder, groupSize ?? 1);
    }
  }

  const locked: RandomGroup[] = cohorts.map((members) => ({
    id: crypto.randomUUID(),
    names: members.map((s) => `${s.firstName} ${s.lastName}`.trim()),
    studentIds: members.map((s) => s.id),
  }));

  return {
    groups: shuffleArray([...locked, ...rest.groups]),
    unsatisfied: rest.unsatisfied,
    lockConflicts,
  };
}

export interface RecentGrouping {
  scope: string;
  groups: { names: string[] }[];
}

export const RECENT_GROUPINGS_KEPT = 3;
const AVOID_REPEAT_TRIES = 200;
const MAX_RECENT_GROUPINGS = 30;

const pairKey = (a: string, b: string) => (a < b ? `${a}\n${b}` : `${b}\n${a}`);

export function recentPairWeights(
  history: RecentGrouping[]
): Map<string, number> {
  const weights = new Map<string, number>();
  history.slice(-RECENT_GROUPINGS_KEPT).forEach((round, i, kept) => {
    const weight = i + 1 + (RECENT_GROUPINGS_KEPT - kept.length);
    for (const group of round.groups) {
      const names = group.names;
      for (let a = 0; a < names.length; a++) {
        for (let b = a + 1; b < names.length; b++) {
          const key = pairKey(names[a], names[b]);
          weights.set(key, (weights.get(key) ?? 0) + weight);
        }
      }
    }
  });
  return weights;
}

export function repeatScore(
  groups: { names: string[] }[],
  weights: ReadonlyMap<string, number>
): number {
  let score = 0;
  for (const group of groups) {
    const names = group.names;
    for (let a = 0; a < names.length; a++) {
      for (let b = a + 1; b < names.length; b++) {
        score += weights.get(pairKey(names[a], names[b])) ?? 0;
      }
    }
  }
  return score;
}

export function makeAvoidingRecent<T extends { groups: RandomGroup[] }>(
  make: () => T & { unsatisfied?: number },
  history: RecentGrouping[]
): T {
  const weights = recentPairWeights(history);
  let best = make();
  if (weights.size === 0) return best;
  let bestUnsat = best.unsatisfied ?? 0;
  let bestScore = repeatScore(best.groups, weights);
  for (
    let i = 1;
    i < AVOID_REPEAT_TRIES && (bestScore > 0 || bestUnsat > 0);
    i++
  ) {
    const next = make();
    const unsat = next.unsatisfied ?? 0;
    if (unsat > bestUnsat) continue;
    const score = repeatScore(next.groups, weights);
    if (unsat < bestUnsat || score < bestScore) {
      best = next;
      bestUnsat = unsat;
      bestScore = score;
    }
  }
  return best;
}

export function addRecentGrouping(
  history: RecentGrouping[] | undefined,
  scope: string,
  groups: RandomGroup[]
): RecentGrouping[] {
  const all = Array.isArray(history) ? history : [];
  const sameScope = all.filter((h) => h.scope === scope);
  const others = all.filter((h) => h.scope !== scope);
  const round: RecentGrouping = {
    scope,
    groups: groups.map((g) => ({ names: [...g.names] })),
  };
  return [
    ...others,
    ...sameScope.slice(-(RECENT_GROUPINGS_KEPT - 1)),
    round,
  ].slice(-MAX_RECENT_GROUPINGS);
}

export function replaceLastRecentGrouping(
  history: RecentGrouping[] | undefined,
  scope: string,
  groups: RandomGroup[]
): RecentGrouping[] {
  const all = Array.isArray(history) ? history : [];
  const idx = all.map((h) => h.scope).lastIndexOf(scope);
  if (idx < 0) return addRecentGrouping(all, scope, groups);
  const round: RecentGrouping = {
    scope,
    groups: groups.map((g) => ({ names: [...g.names] })),
  };
  return all.map((h, i) => (i === idx ? round : h));
}
