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
  LearningAssignment,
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

/** One outgoing route of a node: `to` for Continue, `pass` and `otherwise` for a score, a branch's index. */
export type Outlet = 'to' | 'pass' | 'otherwise' | number;

/** A line on the map: from Start (null) or a node, through one of its routes. */
export interface PathLine {
  from: string | null;
  outlet: Outlet;
}

/** Where a line leads now. */
export function lineTarget(
  nodes: readonly PathNode[],
  line: PathLine
): PathTarget {
  if (line.from === null) return nodes[0]?.id ?? FINISH;
  const next = nodes.find((n) => n.id === line.from)?.next;
  if (!next) return FINISH;
  return outletsOf(next).find((o) => o.outlet === line.outlet)?.to ?? FINISH;
}

/** Each route of a node with its outlet, in map order. */
export function outletsOf(
  next: PathNext
): { outlet: Outlet; to: PathTarget }[] {
  switch (next.kind) {
    case 'go':
      return [{ outlet: 'to', to: next.to }];
    case 'score':
      return [
        { outlet: 'pass', to: next.pass },
        { outlet: 'otherwise', to: next.otherwise },
      ];
    case 'position':
    case 'level':
      return [
        ...next.branches.map((b, i) => ({ outlet: i, to: b.to })),
        { outlet: 'otherwise' as const, to: next.otherwise },
      ];
  }
}

/** The same routes with one outlet pointed somewhere else. */
export function setOutlet(
  next: PathNext,
  outlet: Outlet,
  to: PathTarget
): PathNext {
  switch (next.kind) {
    case 'go':
      return outlet === 'to' ? { ...next, to } : next;
    case 'score':
      if (outlet === 'pass') return { ...next, pass: to };
      return outlet === 'otherwise' ? { ...next, otherwise: to } : next;
    case 'position':
      if (outlet === 'otherwise') return { ...next, otherwise: to };
      return {
        ...next,
        branches: next.branches.map((b, i) =>
          i === outlet ? { ...b, to } : b
        ),
      };
    case 'level':
      if (outlet === 'otherwise') return { ...next, otherwise: to };
      return {
        ...next,
        branches: next.branches.map((b, i) =>
          i === outlet ? { ...b, to } : b
        ),
      };
  }
}

/** Every route that led to `from` leads to `to` instead. */
function redirect(next: PathNext, from: string, to: PathTarget): PathNext {
  return outletsOf(next).reduce(
    (acc, o) => (o.to === from ? setOutlet(acc, o.outlet, to) : acc),
    next
  );
}

/** Puts a module on a line: the line leads to it and it continues where the line went. */
export function insertOnLine(
  nodes: readonly PathNode[],
  line: PathLine,
  moduleId: string,
  id: string
): PathNode[] {
  const added: PathNode = {
    id,
    moduleId,
    next: { kind: 'go', to: lineTarget(nodes, line) },
  };
  if (line.from === null) return [added, ...nodes];
  return [
    ...nodes.map((n) =>
      n.id === line.from
        ? { ...n, next: setOutlet(n.next, line.outlet, id) }
        : n
    ),
    added,
  ];
}

/** The distinct places a node's routes lead, in map order. */
export function healTargets(node: PathNode): PathTarget[] {
  return [...new Set(nextTargets(node.next))];
}

/** Takes a module out and joins the routes into it to `keep`, one of its own targets. */
export function removeHealing(
  nodes: readonly PathNode[],
  id: string,
  keep?: PathTarget
): PathNode[] {
  const removed = nodes.find((n) => n.id === id);
  const to = keep ?? (removed ? healTargets(removed)[0] : FINISH);
  const rest = nodes
    .filter((n) => n.id !== id)
    .map((n) => ({ ...n, next: redirect(n.next, id, to) }));
  if (nodes[0]?.id !== id) return rest;
  // The module it led to starts the path now.
  const start = rest.find((n) => n.id === to);
  return start ? [start, ...rest.filter((n) => n !== start)] : [];
}

/** A node's routes as another kind, each new route joining where an old one led. */
export function changeKind(
  next: PathNext,
  kind: PathNextKind,
  partId: string
): PathNext {
  if (next.kind === kind) return next;
  const outs = outletsOf(next);
  const first = outs[0].to;
  const rest = outs[outs.length - 1].to;
  switch (kind) {
    case 'go':
      return { kind: 'go', to: rest };
    case 'score':
      return {
        kind: 'score',
        partId,
        minPercent: 80,
        pass: first,
        otherwise: rest,
      };
    case 'position':
      return {
        kind: 'position',
        branches: outs.slice(0, -1).map((o) => ({ ids: [], to: o.to })),
        otherwise: rest,
      };
    case 'level':
      return {
        kind: 'level',
        branches: outs.slice(0, -1).map((o) => ({ ids: [], to: o.to })),
        otherwise: rest,
      };
  }
}

/** Node ids that lead to `id` through any route. */
function ancestors(nodes: readonly PathNode[], id: string): Set<string> {
  const out = new Set<string>();
  const queue = [id];
  while (queue.length > 0) {
    const target = queue.shift() ?? '';
    for (const n of nodes) {
      if (!out.has(n.id) && nextTargets(n.next).includes(target)) {
        out.add(n.id);
        queue.push(n.id);
      }
    }
  }
  return out;
}

/** Where a node's routes may lead without looping back: Finish, then the modules that don't lead to it. */
export function routeTargets(
  nodes: readonly PathNode[],
  id: string
): PathTarget[] {
  const before = ancestors(nodes, id);
  return [
    FINISH,
    ...nodes.filter((n) => n.id !== id && !before.has(n.id)).map((n) => n.id),
  ];
}

/** Nodes in route order: the start first, each module after every module that leads to it, routes left to right. */
export function orderNodes(nodes: readonly PathNode[]): PathNode[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const outs = nodes.map((n, i) =>
    [...new Set(nextTargets(n.next))]
      .map((t) => index.get(t))
      .filter((j): j is number => j !== undefined && j !== i && j !== 0)
  );
  // Ties go to the module met first walking out from the start, route by route.
  const rank = nodes.map(() => Infinity);
  const queue = nodes.length > 0 ? [0] : [];
  let seen = 0;
  while (queue.length > 0) {
    const i = queue.shift() ?? 0;
    if (rank[i] !== Infinity) continue;
    rank[i] = seen++;
    queue.push(...outs[i]);
  }
  const before = (a: number, b: number) =>
    rank[a] !== rank[b] ? rank[a] < rank[b] : a < b;
  const indegree = nodes.map(() => 0);
  for (const list of outs) for (const j of list) indegree[j] += 1;
  const placed = new Set<number>();
  const order: number[] = [];
  const ready = new Set(
    nodes.flatMap((_, i) => (indegree[i] === 0 ? [i] : []))
  );
  while (ready.size > 0) {
    let i = -1;
    for (const r of ready) if (i < 0 || before(r, i)) i = r;
    ready.delete(i);
    placed.add(i);
    order.push(i);
    for (const j of outs[i]) {
      indegree[j] -= 1;
      if (indegree[j] === 0 && !placed.has(j)) ready.add(j);
    }
  }
  nodes.forEach((_, i) => {
    if (!placed.has(i)) order.push(i);
  });
  return order.map((i) => nodes[i]);
}

/** Drops the modules no route reaches any more and puts the rest in route order. */
export function tidyPath(nodes: readonly PathNode[]): {
  nodes: PathNode[];
  dropped: PathNode[];
} {
  const reached = reachable(nodes);
  return {
    nodes: orderNodes(nodes.filter((n) => reached.has(n.id))),
    dropped: nodes.filter((n) => !reached.has(n.id)),
  };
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
      out.push(`Select a scored part for module ${n}.`);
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
  outlet: Outlet;
}

const levelName = (id: string) =>
  BUILDING_LEVELS.find((b) => b.id === id)?.label ?? id;

/** "A", "A or B", "A, B or C". */
const orList = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

/** The routes leaving a node, labelled in plain words for the map (L21). */
export function routeLines(
  node: PathNode,
  modules: ReadonlyMap<string, LearningModule>,
  positionName: (id: string) => string
): RouteLine[] {
  const next = node.next;
  switch (next.kind) {
    case 'go':
      return [{ label: '', full: '', to: next.to, outlet: 'to' }];
    case 'score': {
      const part = modules
        .get(node.moduleId)
        ?.parts.find((p) => p.id === next.partId);
      const on = part?.title ? ` on ${part.title}` : '';
      const pass = `Scored ${next.minPercent}% or more`;
      const fail = `Scored under ${next.minPercent}%`;
      return [
        { label: pass, full: pass + on, to: next.pass, outlet: 'pass' },
        {
          label: fail,
          full: fail + on,
          to: next.otherwise,
          outlet: 'otherwise',
        },
      ];
    }
    case 'position':
    case 'level': {
      const lines = next.branches.map((b, i): RouteLine => {
        const names: string[] =
          next.kind === 'position'
            ? b.ids.map(positionName)
            : b.ids.map(levelName);
        const label = !names.length
          ? next.kind === 'position'
            ? 'Select positions'
            : 'Select building levels'
          : next.kind === 'position'
            ? orList(names)
            : `${orList(names)} staff`;
        return { label, full: label, to: b.to, outlet: i };
      });
      return [
        ...lines,
        {
          label: 'Everyone else',
          full: 'Everyone else',
          to: next.otherwise,
          outlet: 'otherwise',
        },
      ];
    }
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

/** Whether a learner can record work on a module, as plProgressV1 checks: Catalog, assigned, an Assign to staff module, or in a path that reaches them. */
export function moduleReachesLearner(
  module: Pick<LearningModule, 'id' | 'catalog'>,
  mine: readonly Pick<LearningAssignment, 'moduleId'>[],
  paths: Iterable<Pick<LearningPath, 'id' | 'catalog' | 'nodes'>>
): boolean {
  if (module.catalog || module.id.startsWith('staff-')) return true;
  const assigned = new Set(mine.map((a) => a.moduleId));
  if (assigned.has(module.id)) return true;
  for (const p of paths) {
    if (
      (p.catalog || assigned.has(p.id)) &&
      p.nodes.some((n) => n.moduleId === module.id)
    ) {
      return true;
    }
  }
  return false;
}
