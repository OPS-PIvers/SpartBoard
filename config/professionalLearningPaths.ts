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

export const PATH_TYPE = 'path';
export const MAX_PATH_MODULES = 20;
export const MAX_BRANCHES = 6;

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

export type LearningPath = Omit<
  LearningModule,
  'parts' | 'minMinutes' | 'staffLink'
> & {
  type: typeof PATH_TYPE;
  nodes: PathNode[];
  curatedModuleIds?: string[];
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
  const curated = Array.isArray(d.curatedModuleIds)
    ? d.curatedModuleIds.filter((m): m is string => typeof m === 'string')
    : null;
  return {
    ...fields,
    type: PATH_TYPE,
    nodes: nodes.slice(0, MAX_PATH_MODULES),
    ...(curated ? { curatedModuleIds: curated } : {}),
  };
}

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

export function pathDoc(
  path: LearningPath,
  curate = false
): Record<string, unknown> {
  const { id: _id, ...data } = path;
  const moduleIds = [
    ...new Set(path.nodes.map((n) => n.moduleId).filter(Boolean)),
  ];
  return {
    ...data,
    moduleIds,
    ...(curate ? { curatedModuleIds: moduleIds } : {}),
  };
}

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

export type Outlet = 'to' | 'pass' | 'otherwise' | number;

export interface PathLine {
  from: string | null;
  outlet: Outlet;
}

export function lineTarget(
  nodes: readonly PathNode[],
  line: PathLine
): PathTarget {
  if (line.from === null) return nodes[0]?.id ?? FINISH;
  const next = nodes.find((n) => n.id === line.from)?.next;
  if (!next) return FINISH;
  return outletsOf(next).find((o) => o.outlet === line.outlet)?.to ?? FINISH;
}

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

function redirect(next: PathNext, from: string, to: PathTarget): PathNext {
  return outletsOf(next).reduce(
    (acc, o) => (o.to === from ? setOutlet(acc, o.outlet, to) : acc),
    next
  );
}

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

export function healTargets(node: PathNode): PathTarget[] {
  return [...new Set(nextTargets(node.next))];
}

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
  const start = rest.find((n) => n.id === to);
  return start ? [start, ...rest.filter((n) => n !== start)] : [];
}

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

export function orderNodes(nodes: readonly PathNode[]): PathNode[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const outs = nodes.map((n, i) =>
    [...new Set(nextTargets(n.next))]
      .map((t) => index.get(t))
      .filter((j): j is number => j !== undefined && j !== i && j !== 0)
  );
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

export function scoredParts(m: LearningModule | undefined) {
  return (m?.parts ?? []).filter(
    (p) =>
      (p.kind === 'quiz' || p.kind === 'video-activity') &&
      (p.requirement.kind === 'submit' || p.requirement.kind === 'score')
  );
}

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

export interface WalkModuleFacts {
  completed: boolean;
  scores: Record<string, number>;
}

export interface WalkLearnerFacts {
  positionId: string;
  buildingLevels: readonly BuildingType[];
}

export interface PathWalk {
  route: { nodeId: string; moduleId: string; done: boolean }[];
  finished: boolean;
}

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

export function moduleFacts(p: LearningProgress | undefined): WalkModuleFacts {
  const scores: Record<string, number> = {};
  for (const [partId, done] of Object.entries(p?.parts ?? {})) {
    if (typeof done.score === 'number') scores[partId] = done.score;
  }
  return { completed: p?.state === 'completed', scores };
}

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

export interface RouteLine {
  label: string;
  full: string;
  to: PathTarget;
  outlet: Outlet;
}

const levelName = (id: string) =>
  BUILDING_LEVELS.find((b) => b.id === id)?.label ?? id;

const orList = (names: readonly string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;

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

export const MAP_CARD_W = 196;
export const MAP_CARD_H = 96;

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
