// Professional Learning module report counts (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): people only as counts, never one person's score.
import {
  assignmentReaches,
  type PlAssignment,
  type PlMember,
} from './plProgressLogic';

export interface PlStatusCounts {
  finished: number;
  inProgress: number;
}

export interface PlModuleCounts {
  /** People an assignment names or reaches, by where they are with the module. */
  assigned: PlStatusCounts & { people: number; notStarted: number };
  /** People who took it without an assignment: from the Catalog or a path. */
  others: PlStatusCounts;
}

/** Everyone the module's assignments reach; a named email counts even without a member record. */
export function assignedPeople(
  assignments: readonly PlAssignment[],
  members: readonly PlMember[]
): Set<string> {
  const out = new Set<string>();
  for (const a of assignments) for (const e of a.emails) out.add(e);
  for (const m of members) {
    if (assignments.some((a) => assignmentReaches(a, m))) out.add(m.email);
  }
  return out;
}

/** Splits learners' states into the assigned group and everyone else. */
export function moduleCounts(
  assigned: ReadonlySet<string>,
  states: ReadonlyMap<string, 'in-progress' | 'completed'>
): PlModuleCounts {
  const counts: PlModuleCounts = {
    assigned: {
      people: assigned.size,
      finished: 0,
      inProgress: 0,
      notStarted: 0,
    },
    others: { finished: 0, inProgress: 0 },
  };
  for (const email of assigned) {
    const state = states.get(email);
    if (state === 'completed') counts.assigned.finished += 1;
    else if (state === 'in-progress') counts.assigned.inProgress += 1;
    else counts.assigned.notStarted += 1;
  }
  for (const [email, state] of states) {
    if (assigned.has(email)) continue;
    if (state === 'completed') counts.others.finished += 1;
    else counts.others.inProgress += 1;
  }
  return counts;
}

/** Parts whose results a report sums up: Quiz and Video Activity Parts with a staff session. */
export const REPORTED_KINDS: readonly string[] = ['quiz', 'video-activity'];
