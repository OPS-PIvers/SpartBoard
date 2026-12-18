// Professional Learning paths on the server (docs/plans/PROFESSIONAL_LEARNING.md L20, L21, B17); walkPath mirrors config/professionalLearningPaths.ts.
import type { PlProgress } from './plProgressLogic';

export const PATH_TYPE = 'path';
export const MAX_PATH_MODULES = 20;
const MAX_BRANCHES = 6;
/** A route target that finishes the path. */
export const FINISH = '';

export interface PathBranch {
  ids: string[];
  to: string;
}

export type PathNext =
  | { kind: 'go'; to: string }
  | {
      kind: 'score';
      partId: string;
      minPercent: number;
      pass: string;
      otherwise: string;
    }
  | { kind: 'position' | 'level'; branches: PathBranch[]; otherwise: string };

export interface PathNode {
  id: string;
  moduleId: string;
  next: PathNext;
}

export interface PlPath {
  status: 'published' | 'draft';
  catalog: boolean;
  version: number;
  nodes: PathNode[];
}

export interface WalkModuleFacts {
  completed: boolean;
  /** Each scored Part's percent, by Part id. */
  scores: Record<string, number>;
}

export interface WalkLearnerFacts {
  positionId: string;
  buildingLevels: string[];
}

export interface PathWalk {
  route: { nodeId: string; moduleId: string; done: boolean }[];
  finished: boolean;
}

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? { ...v } : {};
const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

export const isPathData = (data: unknown): data is Record<string, unknown> =>
  rec(data).type === PATH_TYPE;

function readBranches(raw: unknown): PathBranch[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).slice(0, MAX_BRANCHES).map((b) => {
    const r = rec(b);
    const ids = Array.isArray(r.ids)
      ? (r.ids as unknown[]).filter(
          (x): x is string => typeof x === 'string' && x !== ''
        )
      : [];
    return { ids, to: str(r.to, 40) };
  });
}

function readNext(raw: unknown): PathNext {
  const r = rec(raw);
  if (r.kind === 'score') {
    const min = typeof r.minPercent === 'number' ? r.minPercent : 80;
    return {
      kind: 'score',
      partId: str(r.partId, 40),
      minPercent: Math.min(100, Math.max(1, Math.round(min))),
      pass: str(r.pass, 40),
      otherwise: str(r.otherwise, 40),
    };
  }
  if (r.kind === 'position' || r.kind === 'level') {
    return {
      kind: r.kind,
      branches: readBranches(r.branches),
      otherwise: str(r.otherwise, 40),
    };
  }
  return { kind: 'go', to: str(r.to, 40) };
}

/** A stored path, or null when the doc is not one. */
export function readPath(data: unknown): PlPath | null {
  const d = rec(data);
  if (d.type !== PATH_TYPE) return null;
  const nodes: PathNode[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(d.nodes) ? (d.nodes as unknown[]) : []) {
    const n = rec(raw);
    const id = str(n.id, 40);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    nodes.push({ id, moduleId: str(n.moduleId, 200), next: readNext(n.next) });
  }
  return {
    status: d.status === 'published' ? 'published' : 'draft',
    catalog: d.catalog === true,
    version: typeof d.version === 'number' ? d.version : 1,
    nodes: nodes.slice(0, MAX_PATH_MODULES),
  };
}

/** Which of a node's routes a learner takes: 'to', 'pass', 'otherwise' or a branch index, as the client map names them. */
export type PathOutlet = 'to' | 'pass' | 'otherwise' | number;

export function outletTaken(
  next: PathNext,
  scores: Record<string, number>,
  me: WalkLearnerFacts
): PathOutlet {
  switch (next.kind) {
    case 'go':
      return 'to';
    case 'score': {
      const s = scores[next.partId];
      return s !== undefined && s >= next.minPercent ? 'pass' : 'otherwise';
    }
    case 'position':
    case 'level': {
      const i = next.branches.findIndex((b) =>
        next.kind === 'position'
          ? b.ids.includes(me.positionId)
          : b.ids.some((l) => me.buildingLevels.includes(l))
      );
      return i < 0 ? 'otherwise' : i;
    }
  }
}

/** Where one of a node's routes leads. */
export function outletTarget(next: PathNext, outlet: PathOutlet): string {
  switch (next.kind) {
    case 'go':
      return next.to;
    case 'score':
      return outlet === 'pass' ? next.pass : next.otherwise;
    case 'position':
    case 'level':
      return typeof outlet === 'number'
        ? (next.branches[outlet]?.to ?? next.otherwise)
        : next.otherwise;
  }
}

/** Where one node's route sends a learner who finished its module (L21); a missing score takes Otherwise. */
export function nextTarget(
  next: PathNext,
  scores: Record<string, number>,
  me: WalkLearnerFacts
): string {
  return outletTarget(next, outletTaken(next, scores, me));
}

/** Follows the path from its first module through each finished one; routes never fail anyone (L21). */
export function walkPath(
  nodes: readonly PathNode[],
  facts: (moduleId: string) => WalkModuleFacts | undefined,
  me: WalkLearnerFacts
): PathWalk {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const route: PathWalk['route'] = [];
  let node = nodes[0];
  while (node && route.length < MAX_PATH_MODULES) {
    if (route.some((r) => r.nodeId === node.id)) break;
    const f = facts(node.moduleId);
    const done = f?.completed === true;
    route.push({ nodeId: node.id, moduleId: node.moduleId, done });
    if (!done) return { route, finished: false };
    const to = nextTarget(node.next, f?.scores ?? {}, me);
    if (to === FINISH) return { route, finished: true };
    const following = byId.get(to);
    if (!following) break;
    node = following;
  }
  return { route, finished: false };
}

/** What a module's progress tells the walk: finished, and each scored Part's percent. */
export function moduleFacts(progress: PlProgress | null): WalkModuleFacts {
  const scores: Record<string, number> = {};
  for (const [partId, done] of Object.entries(progress?.parts ?? {})) {
    if (typeof done.score === 'number') scores[partId] = done.score;
  }
  return { completed: progress?.state === 'completed', scores };
}

/** The path's own progress once its walk is finished: the route's modules as its parts. */
export function pathProgress(
  pathId: string,
  path: PlPath,
  walk: PathWalk,
  modules: ReadonlyMap<string, PlProgress | null>,
  assignmentId: string | null,
  now: number
): PlProgress {
  const parts: PlProgress['parts'] = {};
  let startedAt = now;
  for (const step of walk.route) {
    const p = modules.get(step.moduleId);
    parts[step.moduleId] = { at: p?.completedAt ?? now };
    if (p && p.startedAt > 0) startedAt = Math.min(startedAt, p.startedAt);
  }
  return {
    moduleId: pathId,
    moduleVersion: path.version,
    assignmentId,
    state: 'completed',
    parts,
    startedAt,
    updatedAt: now,
    completedAt: now,
  };
}
