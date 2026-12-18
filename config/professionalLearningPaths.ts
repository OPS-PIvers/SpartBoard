// Professional Learning paths (docs/plans/PROFESSIONAL_LEARNING.md L20, L21, B17): a map of modules with routes.
// walkPath decides whether a learner has finished a path.
import type { BuildingType } from '@/types/organization';
import {
  BUILDING_LEVELS,
  parseModule,
  type LearningModule,
} from '@/config/professionalLearningModules';
import type {
  LearnerState,
  LearningProgress,
} from '@/config/professionalLearningDelivery';

/** Paths share pl_modules with modules, marked by this type (B17). */
export const PATH_TYPE = 'path';
export const MAX_PATH_MODULES = 20;
export const MAX_BRANCHES = 6;

/** Another module in the path by its node id, or '' to finish the path. */
export type PathTarget = string;
export const FINISH: PathTarget = '';

export interface PathBranch<T extends string> {
  ids: T[];
  to: PathTarget;
}

export type PathNext =
  | { kind: 'go'; to: PathTarget }
  | {
      kind: 'score';
      partId: string;
      minPercent: number;
      pass: PathTarget;
      otherwise: PathTarget;
    }
  | {
      kind: 'position';
      branches: PathBranch<string>[];
      otherwise: PathTarget;
    }
  | {
      kind: 'level';
      branches: PathBranch<BuildingType>[];
      otherwise: PathTarget;
    };

export type PathNextKind = PathNext['kind'];

export interface PathNode {
  id: string;
  moduleId: string;
  next: PathNext;
}

/** A path keeps a module's catalog and relicensure fields; its nodes replace Parts. */
export type LearningPath = Omit<
  LearningModule,
  'parts' | 'minMinutes' | 'staffLink'
> & {
  type: typeof PATH_TYPE;
  nodes: PathNode[];
};

export const isPathDoc = (data: unknown): boolean =>
  !!data &&
  typeof data === 'object' &&
  'type' in data &&
  data.type === PATH_TYPE;

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? { ...v } : {};

const LEVEL_IDS: readonly BuildingType[] = BUILDING_LEVELS.map((b) => b.id);

function parseBranches<T extends string>(
  raw: unknown,
  known: (id: unknown) => T | null
): PathBranch<T>[] {
  if (!Array.isArray(raw)) return [];
  const out: PathBranch<T>[] = [];
  for (const b of raw as unknown[]) {
    const r = rec(b);
    const ids = Array.isArray(r.ids)
      ? [
          ...new Set(
            (r.ids as unknown[]).map(known).filter((x): x is T => x !== null)
          ),
        ]
      : [];
    out.push({ ids, to: str(r.to, 40) });
  }
  return out.slice(0, MAX_BRANCHES);
}

function parseNext(raw: unknown): PathNext {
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
  if (r.kind === 'position') {
    return {
      kind: 'position',
      branches: parseBranches(r.branches, (x) =>
        typeof x === 'string' && x ? x : null
      ),
      otherwise: str(r.otherwise, 40),
    };
  }
  if (r.kind === 'level') {
    return {
      kind: 'level',
      branches: parseBranches(
        r.branches,
        (x) => LEVEL_IDS.find((l) => l === x) ?? null
      ),
      otherwise: str(r.otherwise, 40),
    };
  }
  return { kind: 'go', to: str(r.to, 40) };
}

/** A stored path, with anything malformed dropped or reset. */
export function parsePath(id: string, data: unknown): LearningPath {
  const d = rec(data);
  const {
    parts: _parts,
    minMinutes: _min,
    staffLink: _link,
    ...fields
  } = parseModule(id, d);
  const nodes: PathNode[] = [];
  const seen = new Set<string>();
  if (Array.isArray(d.nodes)) {
    for (const raw of d.nodes as unknown[]) {
      const n = rec(raw);
      const nodeId = str(n.id, 40);
      if (!nodeId || seen.has(nodeId)) continue;
      seen.add(nodeId);
      nodes.push({
        id: nodeId,
        moduleId: str(n.moduleId, 200),
        next: parseNext(n.next),
      });
    }
  }
  return {
    ...fields,
    type: PATH_TYPE,
    nodes: nodes.slice(0, MAX_PATH_MODULES),
  };
}

/** A blank path for its author. */
export function newPath(
  id: string,
  ownerEmail: string,
  ownerName: string,
  now: number
): LearningPath {
  return {
    id,
    type: PATH_TYPE,
    ownerEmail: ownerEmail.toLowerCase(),
    ownerName,
    title: '',
    objective: '',
    hours: 0,
    category: '',
    topics: [],
    format: 'online',
    positionIds: [],
    buildingLevels: [],
    tags: [],
    nodes: [],
    status: 'draft',
    catalog: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

/** The stored doc: the path without its id, plus its module ids for the server's lookup (B17). */
export function pathDoc(path: LearningPath): Record<string, unknown> {
  const { id: _id, ...data } = path;
  return {
    ...data,
    moduleIds: [...new Set(path.nodes.map((n) => n.moduleId).filter(Boolean))],
  };
}

/** Every target a node's next step can lead to. */
export function nextTargets(next: PathNext): PathTarget[] {
  switch (next.kind) {
    case 'go':
      return [next.to];
    case 'score':
      return [next.pass, next.otherwise];
    case 'position':
    case 'level':
      return [...next.branches.map((b) => b.to), next.otherwise];
  }
}

/** Points every route at a removed node to finish the path instead. */
export function retarget(next: PathNext, removed: string): PathNext {
  const fix = (t: PathTarget) => (t === removed ? FINISH : t);
  switch (next.kind) {
    case 'go':
      return { ...next, to: fix(next.to) };
    case 'score':
      return { ...next, pass: fix(next.pass), otherwise: fix(next.otherwise) };
    case 'position':
      return {
        ...next,
        branches: next.branches.map((b) => ({ ...b, to: fix(b.to) })),
        otherwise: fix(next.otherwise),
      };
    case 'level':
      return {
        ...next,
        branches: next.branches.map((b) => ({ ...b, to: fix(b.to) })),
        otherwise: fix(next.otherwise),
      };
  }
}

/** Parts whose score a route can read: Quiz or Video Activity Parts that need a submission or score. */
export function scoredParts(m: LearningModule | undefined) {
  return (m?.parts ?? []).filter(
    (p) =>
      (p.kind === 'quiz' || p.kind === 'video-activity') &&
      (p.requirement.kind === 'submit' || p.requirement.kind === 'score')
  );
}

/** Node ids reached from the first node through any route. */
export function reachable(nodes: readonly PathNode[]): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Set<string>();
  const queue = nodes.length > 0 ? [nodes[0].id] : [];
  while (queue.length > 0) {
    const id = queue.shift() ?? '';
    const node = byId.get(id);
    if (!node || out.has(id)) continue;
    out.add(id);
    for (const t of nextTargets(node.next)) if (t) queue.push(t);
  }
  return out;
}

/** What still stops a path from being saved, in the order the editor shows it. */
export function pathProblems(
  path: LearningPath,
  modules: ReadonlyMap<string, LearningModule>
): string[] {
  const out: string[] = [];
  if (!path.title) out.push('Add a title.');
  if (path.nodes.length === 0) out.push('Add a module.');
  const order = new Map(path.nodes.map((n, i) => [n.id, i]));
  const reached = reachable(path.nodes);
  const used = new Set<string>();
  path.nodes.forEach((node, i) => {
    const n = i + 1;
    const m = modules.get(node.moduleId);
    if (!m) {
      out.push(`Module ${n} is no longer available. Select another.`);
    } else if (path.status === 'published' && m.status !== 'published') {
      out.push(`Publish ${m.title || 'Untitled module'} first.`);
    }
    if (node.moduleId && used.has(node.moduleId)) {
      out.push(`Module ${n} is already in the path.`);
    }
    used.add(node.moduleId);
    if (i > 0 && !reached.has(node.id)) {
      out.push(`No route leads to module ${n}.`);
    }
    const back = nextTargets(node.next).some(
      (t) => t !== FINISH && (order.get(t) ?? -1) <= i
    );
    if (back) out.push(`Module ${n} must lead to a module after it.`);
    if (
      node.next.kind === 'score' &&
      !scoredParts(m).some(
        (p) => node.next.kind === 'score' && p.id === node.next.partId
      )
    ) {
      out.push(`Select a scored Part for module ${n}.`);
    }
    if (
      (node.next.kind === 'position' || node.next.kind === 'level') &&
      (node.next.branches.length === 0 ||
        node.next.branches.some((b) => b.ids.length === 0))
    ) {
      out.push(
        node.next.kind === 'position'
          ? `Select positions for each route from module ${n}.`
          : `Select building levels for each route from module ${n}.`
      );
    }
  });
  return out;
}

/** What a learner's own work and record show for one module on the path. */
export interface WalkModuleFacts {
  completed: boolean;
  /** Part id to the percent the learner got. */
  scores: Record<string, number>;
}

/** Position and building levels from the learner's member record (L18). */
export interface WalkLearnerFacts {
  positionId: string;
  buildingLevels: readonly BuildingType[];
}

export interface PathWalk {
  /** The nodes on the learner's route so far, in order; the last is open unless the path is finished. */
  route: { nodeId: string; moduleId: string; done: boolean }[];
  finished: boolean;
}

/** Where one node's route sends a learner who finished its module (L21); a missing score takes Otherwise. */
export function nextTarget(
  next: PathNext,
  scores: Record<string, number>,
  me: WalkLearnerFacts
): PathTarget {
  switch (next.kind) {
    case 'go':
      return next.to;
    case 'score': {
      const s = scores[next.partId];
      return s !== undefined && s >= next.minPercent
        ? next.pass
        : next.otherwise;
    }
    case 'position':
      return (
        next.branches.find((b) => b.ids.includes(me.positionId))?.to ??
        next.otherwise
      );
    case 'level':
      return (
        next.branches.find((b) =>
          b.ids.some((l) => me.buildingLevels.includes(l))
        )?.to ?? next.otherwise
      );
  }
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

/** What one module's progress tells the walk. */
export function moduleFacts(p: LearningProgress | undefined): WalkModuleFacts {
  const scores: Record<string, number> = {};
  for (const [partId, done] of Object.entries(p?.parts ?? {})) {
    if (typeof done.score === 'number') scores[partId] = done.score;
  }
  return { completed: p?.state === 'completed', scores };
}

/** How the learner map draws each node: their route, what can still come, and what their route passed by. */
export type PathNodeState = 'done' | 'current' | 'ahead' | 'off-route';

export function pathNodeStates(
  nodes: readonly PathNode[],
  walk: PathWalk,
  me: WalkLearnerFacts
): Map<string, PathNodeState> {
  const out = new Map<string, PathNodeState>();
  for (const r of walk.route) out.set(r.nodeId, r.done ? 'done' : 'current');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const open = walk.finished ? undefined : walk.route.at(-1);
  // Position and level routes are already decided; only a score can still go either way.
  const queue = open ? [open.nodeId] : [];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const node = byId.get(queue.shift() ?? '');
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    if (!out.has(node.id)) out.set(node.id, 'ahead');
    const next =
      node.next.kind === 'position' || node.next.kind === 'level'
        ? [nextTarget(node.next, {}, me)]
        : nextTargets(node.next);
    for (const t of next) if (t) queue.push(t);
  }
  for (const n of nodes) if (!out.has(n.id)) out.set(n.id, 'off-route');
  return out;
}

/** A path's state for the learner (L13): completed only once its record is written. */
export function pathState(
  path: LearningPath,
  progress: ReadonlyMap<string, LearningProgress>,
  dueAt: number | null,
  now: number
): LearnerState {
  const own = progress.get(path.id);
  if (own?.state === 'completed') return 'completed';
  const started = path.nodes.some(
    (n) => Object.keys(progress.get(n.moduleId)?.parts ?? {}).length > 0
  );
  if (dueAt !== null && now > dueAt) return 'overdue';
  return started ? 'in-progress' : 'not-started';
}

/** One outgoing route of a node as the map shows it; an empty label is the only way on. */
export interface RouteLine {
  label: string;
  /** The label with the scored Part named, for a tooltip. */
  full: string;
  to: PathTarget;
}

const levelName = (id: string) =>
  BUILDING_LEVELS.find((b) => b.id === id)?.label ?? id;

const line = (label: string, to: PathTarget, full = label): RouteLine => ({
  label,
  full,
  to,
});

/** The routes leaving a node, labelled for the map (L21). */
export function routeLines(
  node: PathNode,
  modules: ReadonlyMap<string, LearningModule>,
  positionName: (id: string) => string
): RouteLine[] {
  const next = node.next;
  switch (next.kind) {
    case 'go':
      return [line('', next.to)];
    case 'score': {
      const part = modules
        .get(node.moduleId)
        ?.parts.find((p) => p.id === next.partId);
      const pass = `${next.minPercent}% or more`;
      return [
        line(pass, next.pass, part?.title ? `${pass} on ${part.title}` : pass),
        line('Otherwise', next.otherwise),
      ];
    }
    case 'position':
      return [
        ...next.branches.map((b) =>
          line(b.ids.map(positionName).join(', ') || 'No positions', b.to)
        ),
        line('Otherwise', next.otherwise),
      ];
    case 'level':
      return [
        ...next.branches.map((b) =>
          line(b.ids.map(levelName).join(', ') || 'No building levels', b.to)
        ),
        line('Otherwise', next.otherwise),
      ];
  }
}

/** The size of a module's card on the map, in pixels. */
export const MAP_CARD_W = 196;
export const MAP_CARD_H = 96;

/** Each node's row on the map: one below every node that leads to it, in path order. */
export function mapRows(nodes: readonly PathNode[]): PathNode[][] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const row = nodes.map(() => 0);
  nodes.forEach((node, i) => {
    if (i > 0 && row[i] === 0) row[i] = row[i - 1] + 1;
    for (const t of nextTargets(node.next)) {
      const j = t ? index.get(t) : undefined;
      if (j !== undefined && j > i) row[j] = Math.max(row[j], row[i] + 1);
    }
  });
  const rows: PathNode[][] = [];
  nodes.forEach((node, i) => {
    (rows[row[i]] ??= []).push(node);
  });
  return rows.filter((r) => r.length > 0);
}

/** The fewest and most hours a route through the path takes. */
export function routeHours(
  nodes: readonly PathNode[],
  hoursOf: (moduleId: string) => number
): { min: number; max: number } {
  const memo = new Map<string, { min: number; max: number }>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const from = (
    node: PathNode,
    seen: Set<string>
  ): { min: number; max: number } => {
    const hit = memo.get(node.id);
    if (hit) return hit;
    const own = hoursOf(node.moduleId);
    const after = nextTargets(node.next).map((t) => {
      const target = t ? byId.get(t) : undefined;
      if (!target || seen.has(target.id)) return { min: 0, max: 0 };
      return from(target, new Set([...seen, target.id]));
    });
    const out = {
      min: own + Math.min(...after.map((a) => a.min)),
      max: own + Math.max(...after.map((a) => a.max)),
    };
    memo.set(node.id, out);
    return out;
  };
  return nodes.length > 0
    ? from(nodes[0], new Set([nodes[0].id]))
    : { min: 0, max: 0 };
}
