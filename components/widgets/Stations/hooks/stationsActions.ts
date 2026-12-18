import { Station } from '@/types';

type Assignments = Record<string, string | null>;

export interface RotateResult {
  assignments: Assignments;
  stuckStudents: string[];
}

export interface ShuffleResult {
  assignments: Assignments;
  overflowStudents: string[];
  apartConflicts: string[];
  splitCohorts: number;
}

export interface ShuffleConstraints {
  keepTogether?: string[][];
  keepApart?: Map<string, Set<string>>;
}

const sortByOrder = (stations: Station[]): Station[] =>
  [...stations].sort((a, b) => a.order - b.order);

const stationCount = (assignments: Assignments, stationId: string): number => {
  let count = 0;
  for (const value of Object.values(assignments)) {
    if (value === stationId) count++;
  }
  return count;
};

const findFirstUnderCapStation = (
  ordered: Station[],
  startIdx: number,
  counts: Map<string, number>
): Station | null => {
  const n = ordered.length;
  for (let step = 0; step < n; step++) {
    const candidate = ordered[(startIdx + step) % n];
    const limit = candidate.maxStudents;
    if (limit == null || (counts.get(candidate.id) ?? 0) < limit) {
      return candidate;
    }
  }
  return null;
};

export function rotateAssignments(
  stations: Station[],
  assignments: Assignments
): RotateResult {
  const ordered = sortByOrder(stations);
  if (ordered.length === 0) {
    return { assignments, stuckStudents: [] };
  }

  const indexById = new Map(ordered.map((s, i) => [s.id, i]));
  const next: Assignments = {};
  for (const [name, value] of Object.entries(assignments)) {
    if (value == null) {
      next[name] = null;
    } else if (!indexById.has(value)) {
      next[name] = null;
    }
  }

  const buckets = new Map<string, string[]>();
  for (const station of ordered) buckets.set(station.id, []);
  for (const [name, value] of Object.entries(assignments)) {
    if (value) {
      const bucket = buckets.get(value);
      if (bucket) bucket.push(name);
    }
  }

  const counts = new Map<string, number>(ordered.map((s) => [s.id, 0]));
  const stuck: string[] = [];

  for (const station of ordered) {
    const fromIdx = indexById.get(station.id) ?? 0;
    const targetIdx = (fromIdx + 1) % ordered.length;
    const students = buckets.get(station.id) ?? [];
    for (const name of students) {
      const target = findFirstUnderCapStation(ordered, targetIdx, counts);
      if (target) {
        next[name] = target.id;
        counts.set(target.id, (counts.get(target.id) ?? 0) + 1);
      } else {
        next[name] = station.id;
        counts.set(station.id, (counts.get(station.id) ?? 0) + 1);
        stuck.push(name);
      }
    }
  }

  return { assignments: next, stuckStudents: stuck };
}

export function shuffleArray<T>(
  input: T[],
  rng: () => number = Math.random
): T[] {
  const arr = [...input];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function shuffleStudentsIntoStations(
  stations: Station[],
  roster: string[],
  rng: () => number = Math.random,
  constraints: ShuffleConstraints = {}
): ShuffleResult {
  const ordered = sortByOrder(stations);
  if (ordered.length === 0) {
    const next: Assignments = {};
    for (const name of roster) next[name] = null;
    return {
      assignments: next,
      overflowStudents: roster.slice(),
      apartConflicts: [],
      splitCohorts: 0,
    };
  }

  const largestCapacity = ordered.reduce(
    (max, s) =>
      s.maxStudents == null
        ? Number.POSITIVE_INFINITY
        : Math.max(max, s.maxStudents),
    0
  );

  const present = new Set(roster);
  const claimed = new Set<string>();
  const units: string[][] = [];
  let splitCohorts = 0;

  for (const cohort of constraints.keepTogether ?? []) {
    const members = cohort.filter((id) => present.has(id) && !claimed.has(id));
    if (members.length === 0) continue;
    for (const id of members) claimed.add(id);
    if (members.length > largestCapacity) {
      splitCohorts++;
      for (const id of members) units.push([id]);
    } else {
      units.push(members);
    }
  }
  for (const id of roster) {
    if (!claimed.has(id)) units.push([id]);
  }

  const shuffled = shuffleArray(units, rng);
  const next: Assignments = {};
  const counts = new Map<string, number>(ordered.map((s) => [s.id, 0]));
  const occupants = new Map<string, string[]>(ordered.map((s) => [s.id, []]));
  const overflow: string[] = [];
  const apartConflicts: string[] = [];
  const apart = constraints.keepApart;

  const clash = (a: string, b: string): boolean =>
    (apart?.get(a)?.has(b) ?? false) || (apart?.get(b)?.has(a) ?? false);

  const conflictsAt = (stationId: string, unit: string[]): string[] => {
    if (!apart) return [];
    const seated = occupants.get(stationId) ?? [];
    return unit.filter(
      (id) =>
        seated.some((other) => clash(id, other)) ||
        unit.some((other) => other !== id && clash(id, other))
    );
  };

  let cursor = 0;
  for (const unit of shuffled) {
    let chosen: Station | null = null;
    let chosenAttempt = 0;
    let chosenConflicts: string[] = [];
    for (let attempt = 0; attempt < ordered.length; attempt++) {
      const candidate = ordered[(cursor + attempt) % ordered.length];
      const limit = candidate.maxStudents;
      const used = counts.get(candidate.id) ?? 0;
      if (limit != null && used + unit.length > limit) continue;
      const conflicts = conflictsAt(candidate.id, unit);
      if (chosen === null || conflicts.length < chosenConflicts.length) {
        chosen = candidate;
        chosenAttempt = attempt;
        chosenConflicts = conflicts;
      }
      if (chosenConflicts.length === 0) break;
    }
    if (!chosen) {
      for (const id of unit) {
        next[id] = null;
        overflow.push(id);
      }
      continue;
    }
    const seated = occupants.get(chosen.id) ?? [];
    for (const id of unit) {
      next[id] = chosen.id;
      seated.push(id);
    }
    occupants.set(chosen.id, seated);
    counts.set(chosen.id, (counts.get(chosen.id) ?? 0) + unit.length);
    apartConflicts.push(...chosenConflicts);
    cursor = (cursor + chosenAttempt + 1) % ordered.length;
  }

  return {
    assignments: next,
    overflowStudents: overflow,
    apartConflicts,
    splitCohorts,
  };
}

export function resetAllAssignments(roster: string[]): Assignments {
  const next: Assignments = {};
  for (const name of roster) next[name] = null;
  return next;
}

export function resetStation(
  assignments: Assignments,
  stationId: string
): Assignments {
  const next: Assignments = {};
  for (const [name, value] of Object.entries(assignments)) {
    next[name] = value === stationId ? null : value;
  }
  return next;
}

export { stationCount };
