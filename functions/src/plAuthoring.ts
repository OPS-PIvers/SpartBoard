// Professional Learning modules and paths as the connector writes them; mirrors parseModule, moduleProblems, pathProblems and orderNodes in config/.
import {
  FINISH,
  MAX_PATH_MODULES,
  PATH_TYPE,
  type PathNext,
} from './plPathLogic';

export const PL_CATEGORIES = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
] as const;
export const PL_TOPICS = [
  'pbis',
  'curricula',
  'reading',
  'mental-health',
  'suicide',
  'english-learners',
  'cultural',
  'american-indian',
] as const;
export const PL_FORMATS = ['online', 'in-person', 'mixed'] as const;
export const PL_LEVELS = ['elementary', 'middle', 'high', 'other'] as const;
export const PL_ACTIVITY_KINDS = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
] as const;
export const PL_PART_KINDS = [
  ...PL_ACTIVITY_KINDS,
  'link',
  'upload',
  'reflection',
  'event',
] as const;
export type PlPartKind = (typeof PL_PART_KINDS)[number];
export type PlActivityKind = (typeof PL_ACTIVITY_KINDS)[number];
export type PlRequirementKind = 'none' | 'view' | 'submit' | 'score';

/** Requirements each Part kind can carry (L8), as REQUIREMENT_OPTIONS in config/. */
export const PL_REQUIREMENTS: Record<PlPartKind, readonly PlRequirementKind[]> =
  {
    quiz: ['none', 'submit', 'score'],
    'video-activity': ['none', 'view', 'submit', 'score'],
    'guided-learning': ['none', 'view', 'submit'],
    'mini-app': ['none', 'view', 'submit'],
    flashcards: ['none', 'view', 'submit'],
    link: ['none', 'view'],
    upload: ['none', 'submit'],
    reflection: ['none', 'submit'],
    event: ['none', 'submit'],
  };

/** Where each activity kind lives in the author's Library. */
export const PL_LIBRARY: Record<PlActivityKind, string> = {
  quiz: 'quizzes',
  'video-activity': 'video_activities',
  'guided-learning': 'guided_learning',
  'mini-app': 'miniapps',
  flashcards: 'flashcard_sets',
};

export const PL_MAX_PARTS = 20;
export const PL_MAX_TITLE = 120;
export const PL_MAX_TEXT = 1000;
export const PL_MAX_ATTEMPTS = 10;
export const PL_MAX_WAIT_HOURS = 168;
export const PL_MAX_HOURS = 100;
export const PL_MAX_BRANCHES = 6;

export const isActivityKind = (k: PlPartKind): k is PlActivityKind =>
  (PL_ACTIVITY_KINDS as readonly string[]).includes(k);

export interface PartInput {
  id?: string;
  kind: PlPartKind;
  title: string;
  item_id?: string;
  url?: string;
  prompt?: string;
  requirement?: {
    kind: PlRequirementKind;
    min_percent?: number;
    max_attempts?: number;
    wait_hours?: number;
  };
}

/** Catalog fields modules and paths share. */
export interface DetailsInput {
  title: string;
  objective?: string;
  category?: (typeof PL_CATEGORIES)[number] | '';
  topics?: (typeof PL_TOPICS)[number][];
  format?: (typeof PL_FORMATS)[number];
  position_ids?: string[];
  building_levels?: (typeof PL_LEVELS)[number][];
  tags?: string[];
  catalog?: boolean;
}

export interface ModuleInput extends DetailsInput {
  hours: number;
  min_minutes?: number;
  parts: PartInput[];
}

export interface StoredPart {
  id: string;
  kind: PlPartKind;
  title: string;
  itemId?: string;
  url?: string;
  prompt?: string;
  requirement: {
    kind: PlRequirementKind;
    minPercent?: number;
    maxAttempts?: number;
    waitHours?: number;
  };
}

const attemptLimits = (maxAttempts: unknown, waitHours: unknown) => {
  const whole = (v: unknown, max: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(0, Math.round(v)))
      : 0;
  const a = whole(maxAttempts, PL_MAX_ATTEMPTS);
  const w = whole(waitHours, PL_MAX_WAIT_HOURS);
  return { ...(a ? { maxAttempts: a } : {}), ...(w ? { waitHours: w } : {}) };
};

/** The district's positions and tags (pl_config/settings). */
export interface PlConfig {
  positions: { id: string; name: string }[];
  tags: string[];
}

export function readPlConfig(data: unknown): PlConfig {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  const positions = Array.isArray(d.positions)
    ? (d.positions as unknown[]).flatMap((raw) => {
        const p: Record<string, unknown> =
          raw && typeof raw === 'object' ? { ...raw } : {};
        return typeof p.id === 'string' && typeof p.name === 'string'
          ? [{ id: p.id, name: p.name }]
          : [];
      })
    : [];
  const tags = Array.isArray(d.tags)
    ? (d.tags as unknown[]).filter((t): t is string => typeof t === 'string')
    : [];
  return { positions, tags };
}

/** A module's hours in quarter hours, as parseModule keeps them. */
export const quarterHours = (hours: number): number =>
  Math.round(Math.min(PL_MAX_HOURS, Math.max(0, hours)) * 4) / 4;

const unique = <T>(list: readonly T[] | undefined): T[] => [
  ...new Set(list ?? []),
];

/** The stored catalog fields, plus what stops them from saving. */
export function buildDetails(
  input: DetailsInput,
  config: PlConfig
): { fields: Record<string, unknown>; problems: string[] } {
  const problems: string[] = [];
  const title = input.title.trim().slice(0, PL_MAX_TITLE);
  if (!title) problems.push('Add a title.');
  const known = new Set(config.positions.map((p) => p.id));
  const positionIds = unique(input.position_ids);
  const badPositions = positionIds.filter((id) => !known.has(id));
  if (badPositions.length > 0) {
    problems.push(
      `Unknown position ids: ${badPositions.join(', ')}. Use the ids list_learning_modules returns.`
    );
  }
  const tagSet = new Set(config.tags);
  const tags = unique(
    input.tags?.map((t) => t.trim().slice(0, 60)).filter(Boolean)
  );
  const badTags = tags.filter((t) => !tagSet.has(t));
  if (badTags.length > 0) {
    problems.push(
      `Unknown tags: ${badTags.join(', ')}. Use the tags list_learning_modules returns.`
    );
  }
  return {
    fields: {
      title,
      objective: (input.objective ?? '').trim().slice(0, PL_MAX_TEXT),
      category: input.category ?? '',
      topics: unique(input.topics),
      format: input.format ?? 'online',
      positionIds,
      buildingLevels: unique(input.building_levels),
      tags,
      catalog: input.catalog === true,
    },
    problems,
  };
}

/** Stored Parts from the tool's Parts, keeping the ids of Parts that were there before. */
export function buildParts(
  inputs: readonly PartInput[],
  previous: readonly StoredPart[],
  newId: () => string
): { parts: StoredPart[]; problems: string[] } {
  const problems: string[] = [];
  if (inputs.length > PL_MAX_PARTS) {
    problems.push(`A module holds up to ${PL_MAX_PARTS} Parts.`);
  }
  const before = new Set(previous.map((p) => p.id));
  const used = new Set<string>();
  const parts = inputs.slice(0, PL_MAX_PARTS).map((input, i): StoredPart => {
    const n = i + 1;
    const id =
      input.id && before.has(input.id) && !used.has(input.id)
        ? input.id
        : newId();
    used.add(id);
    const req = input.requirement ?? { kind: 'none' as const };
    if (!PL_REQUIREMENTS[input.kind].includes(req.kind)) {
      problems.push(
        `Part ${n}: a ${input.kind} Part's requirement can be ${PL_REQUIREMENTS[input.kind].join(', ')}.`
      );
    }
    const part: StoredPart = {
      id,
      kind: input.kind,
      title: input.title.trim().slice(0, PL_MAX_TITLE),
      requirement:
        req.kind === 'score'
          ? {
              kind: 'score',
              minPercent: Math.round(
                Math.min(100, Math.max(1, req.min_percent ?? 80))
              ),
              ...attemptLimits(req.max_attempts, req.wait_hours),
            }
          : { kind: req.kind },
    };
    const itemId = input.item_id?.trim();
    const url = input.url?.trim();
    const prompt = input.prompt?.trim().slice(0, PL_MAX_TEXT);
    if (isActivityKind(input.kind)) {
      if (itemId) part.itemId = itemId;
      else problems.push(`Part ${n} needs an activity: set item_id.`);
    }
    if (input.kind === 'link') {
      if (url && /^https:\/\/\S+$/i.test(url)) part.url = url.slice(0, 2000);
      else problems.push(`Part ${n} needs a link that starts with https://.`);
    }
    if (input.kind === 'reflection' || input.kind === 'upload') {
      if (prompt) part.prompt = prompt;
      else problems.push(`Part ${n} needs a prompt.`);
    }
    if (input.kind === 'event' && prompt) part.prompt = prompt;
    return part;
  });
  return { parts, problems };
}

/** Parts a score route can read: Quiz or Video Activity Parts that need a submission or score. */
export const scoredPartIds = (parts: readonly StoredPart[]): string[] =>
  parts
    .filter(
      (p) =>
        (p.kind === 'quiz' || p.kind === 'video-activity') &&
        (p.requirement.kind === 'submit' || p.requirement.kind === 'score')
    )
    .map((p) => p.id);

export function readStoredParts(data: unknown): StoredPart[] {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  if (!Array.isArray(d.parts)) return [];
  return (d.parts as unknown[]).flatMap((raw) => {
    const p: Record<string, unknown> =
      raw && typeof raw === 'object' ? { ...raw } : {};
    const kind = PL_PART_KINDS.find((k) => k === p.kind);
    if (typeof p.id !== 'string' || !kind) return [];
    const r: Record<string, unknown> =
      p.requirement && typeof p.requirement === 'object'
        ? { ...p.requirement }
        : {};
    const rk = (['view', 'submit', 'score'] as const).find((k) => k === r.kind);
    const part: StoredPart = {
      id: p.id,
      kind,
      title: typeof p.title === 'string' ? p.title : '',
      requirement:
        rk === 'score'
          ? {
              kind: 'score',
              minPercent: typeof r.minPercent === 'number' ? r.minPercent : 80,
              ...attemptLimits(r.maxAttempts, r.waitHours),
            }
          : { kind: rk ?? 'none' },
    };
    if (typeof p.itemId === 'string' && p.itemId) part.itemId = p.itemId;
    if (typeof p.url === 'string' && p.url) part.url = p.url;
    if (typeof p.prompt === 'string' && p.prompt) part.prompt = p.prompt;
    return [part];
  });
}

/** One step of a path as the tool takes it: the module, then where its routes lead (a module id or "finish"). */
export type ThenInput =
  | { kind: 'continue'; to: string }
  | {
      kind: 'score';
      part_id: string;
      min_percent: number;
      score_at_least_to: string;
      score_below_to: string;
    }
  | {
      kind: 'position';
      routes: { position_ids: string[]; to: string }[];
      everyone_else_to: string;
    }
  | {
      kind: 'building_level';
      routes: { building_levels: (typeof PL_LEVELS)[number][]; to: string }[];
      everyone_else_to: string;
    };

export interface StepInput {
  module_id: string;
  /** Leave out to go on to the next step, or finish after the last one. */
  then?: ThenInput;
}

/** What the server knows of each module a path names. */
export interface StepModule {
  title: string;
  isPath: boolean;
  editable: boolean;
  parts: StoredPart[];
}

export interface StoredNode {
  id: string;
  moduleId: string;
  next: PathNext;
}

export const FINISH_WORD = 'finish';

export const nextTargets = (next: PathNext): string[] =>
  next.kind === 'go'
    ? [next.to]
    : next.kind === 'score'
      ? [next.pass, next.otherwise]
      : [...next.branches.map((b) => b.to), next.otherwise];

/** Nodes in route order, as orderNodes in config/: the start first, each after every node leading to it, routes left to right. */
export function orderNodes(nodes: readonly StoredNode[]): StoredNode[] {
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

/** True when some route leads back to a module it came from. */
function hasLoop(nodes: readonly StoredNode[]): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const state = new Map<string, 'open' | 'done'>();
  const visit = (id: string): boolean => {
    const s = state.get(id);
    if (s === 'open') return true;
    if (s === 'done') return false;
    state.set(id, 'open');
    const node = byId.get(id);
    const loops = node
      ? nextTargets(node.next).some((t) => t !== FINISH && visit(t))
      : false;
    state.set(id, 'done');
    return loops;
  };
  return nodes.some((n) => visit(n.id));
}

function reachable(nodes: readonly StoredNode[]): Set<string> {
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

/** Stored nodes from the tool's steps, in route order, keeping the node ids modules had before; or what stops them. */
export function buildNodes(
  steps: readonly StepInput[],
  previous: readonly StoredNode[],
  modules: ReadonlyMap<string, StepModule>,
  config: PlConfig,
  newId: () => string
): { nodes: StoredNode[]; problems: string[] } {
  const problems: string[] = [];
  if (steps.length === 0) problems.push('Add a module.');
  if (steps.length > MAX_PATH_MODULES) {
    problems.push(`A path holds up to ${MAX_PATH_MODULES} modules.`);
  }
  const nameOf = (id: string) => modules.get(id)?.title || id;
  const seen = new Set<string>();
  steps.forEach((s, i) => {
    const m = modules.get(s.module_id);
    const n = i + 1;
    if (seen.has(s.module_id)) {
      problems.push(`${nameOf(s.module_id)} is on the path twice.`);
    }
    seen.add(s.module_id);
    if (!m) {
      problems.push(
        `Step ${n}: module ${s.module_id} was not found. Use list_learning_modules for its id.`
      );
    } else if (m.isPath) {
      problems.push(`Step ${n}: ${m.title} is a path. A path holds modules.`);
    } else if (!m.editable) {
      problems.push(`Step ${n}: ${m.title} belongs to another author.`);
    }
  });
  if (problems.length > 0) return { nodes: [], problems };

  const prevIds = new Map(previous.map((p) => [p.moduleId, p.id]));
  const nodeIdOf = new Map(
    steps.map((s) => [s.module_id, prevIds.get(s.module_id) ?? newId()])
  );
  const positions = new Set(config.positions.map((p) => p.id));
  const nodes = steps.map((s, i): StoredNode => {
    const n = i + 1;
    const target = (to: string): string => {
      const t = to.trim();
      if (t.toLowerCase() === FINISH_WORD) return FINISH;
      const id = nodeIdOf.get(t);
      if (!id) {
        problems.push(
          `Step ${n} leads to ${t}, which is not on the path. Use a module_id from the steps or "finish".`
        );
        return FINISH;
      }
      if (t === s.module_id) problems.push(`Step ${n} leads to itself.`);
      return id;
    };
    const id = nodeIdOf.get(s.module_id) ?? newId();
    const then: ThenInput = s.then ?? {
      kind: 'continue',
      to: steps[i + 1]?.module_id ?? FINISH_WORD,
    };
    if (then.kind === 'continue') {
      return {
        id,
        moduleId: s.module_id,
        next: { kind: 'go', to: target(then.to) },
      };
    }
    if (then.kind === 'score') {
      const scored = scoredPartIds(modules.get(s.module_id)?.parts ?? []);
      if (!scored.includes(then.part_id)) {
        problems.push(
          scored.length
            ? `Step ${n}: part_id must be a scored Part of ${nameOf(s.module_id)}: ${scored.join(', ')}.`
            : `Step ${n}: ${nameOf(s.module_id)} has no Quiz or Video Activity Part that needs a submission or score.`
        );
      }
      return {
        id,
        moduleId: s.module_id,
        next: {
          kind: 'score',
          partId: then.part_id,
          minPercent: Math.round(Math.min(100, Math.max(1, then.min_percent))),
          pass: target(then.score_at_least_to),
          otherwise: target(then.score_below_to),
        },
      };
    }
    if (then.routes.length === 0 || then.routes.length > PL_MAX_BRANCHES) {
      problems.push(`Step ${n} needs 1 to ${PL_MAX_BRANCHES} routes.`);
    }
    const branches = then.routes.slice(0, PL_MAX_BRANCHES).map((r, j) => {
      const ids = unique(
        'position_ids' in r ? r.position_ids : r.building_levels
      );
      if (ids.length === 0) {
        problems.push(
          then.kind === 'position'
            ? `Step ${n}, route ${j + 1}: select positions.`
            : `Step ${n}, route ${j + 1}: select building levels.`
        );
      }
      if (then.kind === 'position') {
        const bad = ids.filter((x) => !positions.has(x));
        if (bad.length > 0) {
          problems.push(
            `Step ${n}, route ${j + 1}: unknown position ids ${bad.join(', ')}.`
          );
        }
      }
      return { ids, to: target(r.to) };
    });
    return {
      id,
      moduleId: s.module_id,
      next: {
        kind: then.kind === 'position' ? 'position' : 'level',
        branches,
        otherwise: target(then.everyone_else_to),
      },
    };
  });
  if (problems.length > 0) return { nodes: [], problems };
  if (hasLoop(nodes)) {
    return {
      nodes: [],
      problems: [
        'A route leads back to an earlier module. Routes only lead forward.',
      ],
    };
  }
  const reached = reachable(nodes);
  for (const node of nodes) {
    if (!reached.has(node.id)) {
      problems.push(`No route leads to ${nameOf(node.moduleId)}.`);
    }
  }
  return { nodes: problems.length ? [] : orderNodes(nodes), problems };
}

/** A stored path's steps as the tool shows them: module ids in place of node ids. */
export function stepsOf(nodes: readonly StoredNode[]): StepInput[] {
  const moduleOf = new Map(nodes.map((n) => [n.id, n.moduleId]));
  const to = (t: string) =>
    t === FINISH ? FINISH_WORD : (moduleOf.get(t) ?? FINISH_WORD);
  return nodes.map((n): StepInput => {
    const next = n.next;
    switch (next.kind) {
      case 'go':
        return {
          module_id: n.moduleId,
          then: { kind: 'continue', to: to(next.to) },
        };
      case 'score':
        return {
          module_id: n.moduleId,
          then: {
            kind: 'score',
            part_id: next.partId,
            min_percent: next.minPercent,
            score_at_least_to: to(next.pass),
            score_below_to: to(next.otherwise),
          },
        };
      case 'position':
        return {
          module_id: n.moduleId,
          then: {
            kind: 'position',
            routes: next.branches.map((b) => ({
              position_ids: b.ids,
              to: to(b.to),
            })),
            everyone_else_to: to(next.otherwise),
          },
        };
      case 'level':
        return {
          module_id: n.moduleId,
          then: {
            kind: 'building_level',
            routes: next.branches.map((b) => ({
              building_levels: b.ids.filter(
                (x): x is (typeof PL_LEVELS)[number] =>
                  (PL_LEVELS as readonly string[]).includes(x)
              ),
              to: to(b.to),
            })),
            everyone_else_to: to(next.otherwise),
          },
        };
    }
  });
}

export { PATH_TYPE };
