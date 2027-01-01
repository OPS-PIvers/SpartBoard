import {
  assignmentReaches,
  type PlAssignment,
  type PlMember,
  type PlPart,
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
  assigned: PlStatusCounts & { people: number; notStarted: number };
  others: PlStatusCounts;
}

const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1);

export function assignedPeople(
  assignments: readonly PlAssignment[],
  staff: { members: readonly PlMember[]; left?: ReadonlySet<string> }
): Set<string> {
  const out = new Set<string>();
  const domains = new Set(staff.members.map((m) => domainOf(m.email)));
  const inDistrict = (email: string) =>
    domains.size === 0 || domains.has(domainOf(email));
  for (const a of assignments) {
    for (const e of a.emails)
      if (!staff.left?.has(e) && inDistrict(e)) out.add(e);
  }
  for (const m of staff.members) {
    if (assignments.some((a) => assignmentReaches(a, m))) out.add(m.email);
  }
  return out;
}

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

export const REPORTED_KINDS: readonly string[] = ['quiz', 'video-activity'];

export interface PlStatementAverage {
  text: string;
  average: number | null;
}

export function feedbackAverages(
  part: PlPart,
  progress: Iterable<PlProgress>,
  minGroup: number
): { hidden: boolean; finished: number; statements: PlStatementAverage[] } {
  const answers = [...progress].flatMap((p) => {
    const ratings = p.parts[part.id]?.ratings;
    return ratings ? [ratings] : [];
  });
  if (answers.length < minGroup) {
    return { hidden: true, finished: 0, statements: [] };
  }
  const statements = (part.statements ?? []).map(({ id, text }) => {
    const given = answers.flatMap((r) => (Object.hasOwn(r, id) ? [r[id]] : []));
    const sum = given.reduce((a, b) => a + b, 0);
    return {
      text,
      average:
        given.length < minGroup
          ? null
          : Math.round((sum / given.length) * 10) / 10,
    };
  });
  return { hidden: false, finished: answers.length, statements };
}

export interface PlPathReport extends PlModuleCounts {
  nodes: Record<string, { reached: number; finished: number }>;
  lines: Record<string, number>;
  routesHidden?: boolean;
}

const NO_FACTS: WalkLearnerFacts = { positionId: '', buildingLevels: [] };

export function pathCounts(
  path: PlPath,
  assigned: ReadonlySet<string>,
  progress: ReadonlyMap<string, ReadonlyMap<string, PlProgress>>,
  factsOf: (email: string) => WalkLearnerFacts | undefined,
  minGroup = 0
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
  const counts = moduleCounts(assigned, states);
  if (states.size < minGroup)
    return { ...counts, nodes: {}, lines: {}, routesHidden: true };
  return { ...counts, nodes, lines };
}
