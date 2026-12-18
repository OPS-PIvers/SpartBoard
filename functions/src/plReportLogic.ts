// Professional Learning module report counts (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): people only as counts, never one person's score.
import {
  assignmentReaches,
  type PlAssignment,
  type PlMember,
  type PlProgress,
} from './plProgressLogic';
import {
  moduleFacts,
  outletTaken,
  walkPath,
  type PlPath,
  type WalkLearnerFacts,
} from './plPathLogic';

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

/** Everyone the module's assignments reach; a named email counts even without a member record, unless that member has left. */
export function assignedPeople(
  assignments: readonly PlAssignment[],
  staff: { members: readonly PlMember[]; left?: ReadonlySet<string> }
): Set<string> {
  const out = new Set<string>();
  for (const a of assignments) {
    for (const e of a.emails) if (!staff.left?.has(e)) out.add(e);
  }
  for (const m of staff.members) {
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

export interface PlPathReport extends PlModuleCounts {
  /** By node id: people whose route has reached its module, and those who finished it. */
  nodes: Record<string, { reached: number; finished: number }>;
  /** People who took each line, keyed `from|outlet`; Start is an empty from. */
  lines: Record<string, number>;
}

const NO_FACTS: WalkLearnerFacts = { positionId: '', buildingLevels: [] };

/** Walks each person on the path: everyone assigned, and anyone who started its first module. */
export function pathCounts(
  path: PlPath,
  assigned: ReadonlySet<string>,
  progress: ReadonlyMap<string, ReadonlyMap<string, PlProgress>>,
  factsOf: (email: string) => WalkLearnerFacts | undefined
): PlPathReport {
  const first = path.nodes[0];
  const people = new Set(assigned);
  if (first)
    for (const e of progress.get(first.moduleId)?.keys() ?? []) people.add(e);
  const byId = new Map(path.nodes.map((n) => [n.id, n]));
  const states = new Map<string, 'in-progress' | 'completed'>();
  const nodes: PlPathReport['nodes'] = {};
  const lines: PlPathReport['lines'] = {};
  const bump = (key: string) => {
    lines[key] = (lines[key] ?? 0) + 1;
  };
  for (const email of people) {
    const mine = (moduleId: string) => progress.get(moduleId)?.get(email);
    const me = factsOf(email) ?? NO_FACTS;
    const walk = walkPath(
      path.nodes,
      (moduleId) => {
        const p = mine(moduleId);
        return p ? moduleFacts(p) : undefined;
      },
      me
    );
    const started = walk.route.some((r) => mine(r.moduleId));
    if (!started) continue;
    states.set(email, walk.finished ? 'completed' : 'in-progress');
    bump('|to');
    for (const step of walk.route) {
      const n = (nodes[step.nodeId] ??= { reached: 0, finished: 0 });
      n.reached += 1;
      if (!step.done) continue;
      n.finished += 1;
      const node = byId.get(step.nodeId);
      const facts = moduleFacts(mine(step.moduleId) ?? null);
      if (node) bump(`${node.id}|${outletTaken(node.next, facts.scores, me)}`);
    }
  }
  return { ...moduleCounts(assigned, states), nodes, lines };
}
