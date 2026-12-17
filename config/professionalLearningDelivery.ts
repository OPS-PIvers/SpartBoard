// Professional Learning delivery (docs/plans/PROFESSIONAL_LEARNING.md L13): Required assignments, progress and what a learner sees.
// assignmentReaches mirrors functions/src/plProgressLogic.ts, which enforces it.
import type { BuildingType } from '@/types/organization';
import type {
  LearningModule,
  ModulePart,
} from '@/config/professionalLearningModules';

export const PL_ASSIGNMENTS_COLLECTION = 'pl_assignments';
export const MAX_REFLECTION = 5000;
export const plProgressPath = (email: string) => `pl_progress/${email}/items`;

export interface LearningAssignment {
  id: string;
  moduleId: string;
  ownerEmail: string;
  positionIds: string[];
  buildingIds: string[];
  emails: string[];
  /** End of the due day in ms, or null for no due date. */
  dueAt: number | null;
  createdAt: number;
}

export interface PartDone {
  at: number;
  text?: string;
}

export interface LearningProgress {
  moduleId: string;
  state: 'in-progress' | 'completed';
  parts: Record<string, PartDone>;
  startedAt: number;
  completedAt: number | null;
}

/** Who the signed-in person is for targeting (L18). */
export interface LearnerFacts {
  email: string;
  positionId: string;
  buildingIds: string[];
  buildingLevels: BuildingType[];
}

export type LearnerState =
  'not-started' | 'in-progress' | 'completed' | 'overdue';

export const LEARNER_STATE_LABELS: Record<LearnerState, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  completed: 'Completed',
  overdue: 'Overdue',
};

export const hoursText = (h: number) => `${h} ${h === 1 ? 'hour' : 'hours'}`;

export const dateText = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

const strings = (v: unknown): string[] =>
  Array.isArray(v)
    ? (v as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];

export function parseAssignment(
  id: string,
  data: unknown
): LearningAssignment | null {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  if (typeof d.moduleId !== 'string' || !d.moduleId) return null;
  return {
    id,
    moduleId: d.moduleId,
    ownerEmail: typeof d.ownerEmail === 'string' ? d.ownerEmail : '',
    positionIds: strings(d.positionIds),
    buildingIds: strings(d.buildingIds),
    emails: strings(d.emails).map((e) => e.toLowerCase()),
    dueAt: typeof d.dueAt === 'number' ? d.dueAt : null,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
  };
}

export function parseProgress(
  moduleId: string,
  data: unknown
): LearningProgress {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  const parts: Record<string, PartDone> = {};
  if (d.parts && typeof d.parts === 'object') {
    const entries: [string, unknown][] = Object.entries(d.parts);
    for (const [id, raw] of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const p: Record<string, unknown> = { ...raw };
      if (typeof p.at !== 'number') continue;
      parts[id] =
        typeof p.text === 'string' ? { at: p.at, text: p.text } : { at: p.at };
    }
  }
  return {
    moduleId,
    state: d.state === 'completed' ? 'completed' : 'in-progress',
    parts,
    startedAt: typeof d.startedAt === 'number' ? d.startedAt : 0,
    completedAt: typeof d.completedAt === 'number' ? d.completedAt : null,
  };
}

/** An assignment reaches a person named in it, or one whose position and building both match its lists. */
export function assignmentReaches(
  a: LearningAssignment,
  me: LearnerFacts
): boolean {
  if (a.emails.includes(me.email)) return true;
  if (a.positionIds.length === 0 && a.buildingIds.length === 0) return false;
  const positionOk =
    a.positionIds.length === 0 || a.positionIds.includes(me.positionId);
  const buildingOk =
    a.buildingIds.length === 0 ||
    a.buildingIds.some((b) => me.buildingIds.includes(b));
  return positionOk && buildingOk;
}

/** A Catalog module's audience fields only narrow the list; empty means everyone (L13). */
export function catalogFits(m: LearningModule, me: LearnerFacts): boolean {
  const positionOk =
    m.positionIds.length === 0 || m.positionIds.includes(me.positionId);
  const levelOk =
    m.buildingLevels.length === 0 ||
    m.buildingLevels.some((l) => me.buildingLevels.includes(l));
  return positionOk && levelOk;
}

export function learnerState(
  progress: LearningProgress | undefined,
  dueAt: number | null,
  now: number
): LearnerState {
  if (progress?.state === 'completed') return 'completed';
  if (dueAt !== null && now > dueAt) return 'overdue';
  return progress && Object.keys(progress.parts).length > 0
    ? 'in-progress'
    : 'not-started';
}

export type PartState = 'done' | 'open' | 'locked';

/** Each Part is done, open, or locked behind an earlier Part's unmet requirement (L8). */
export function partStates(
  parts: readonly ModulePart[],
  progress: LearningProgress | undefined
): PartState[] {
  const done = progress?.parts ?? {};
  let blocked = false;
  return parts.map((p) => {
    if (done[p.id]) return 'done';
    const state: PartState = blocked ? 'locked' : 'open';
    if (p.requirement.kind !== 'none') blocked = true;
    return state;
  });
}

/** The end of a picked day (yyyy-mm-dd) in local time. */
export function dueAtFromDate(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  return new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    23,
    59,
    59,
    999
  ).getTime();
}

export type CatalogSort = 'title' | 'hours' | 'newest';

export interface CatalogFilters {
  search: string;
  category: string;
  topic: string;
  tag: string;
  sort: CatalogSort;
}

export const EMPTY_FILTERS: CatalogFilters = {
  search: '',
  category: '',
  topic: '',
  tag: '',
  sort: 'title',
};

/** Searches title, objective and tags, filters by the module fields (L10) and sorts. */
export function filterCatalog(
  modules: readonly LearningModule[],
  f: CatalogFilters
): LearningModule[] {
  const q = f.search.trim().toLowerCase();
  const out = modules.filter(
    (m) =>
      (!q ||
        m.title.toLowerCase().includes(q) ||
        m.objective.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))) &&
      (!f.category || m.category === f.category) &&
      (!f.topic || m.topics.some((t) => t === f.topic)) &&
      (!f.tag || m.tags.includes(f.tag))
  );
  const by: Record<
    CatalogSort,
    (a: LearningModule, b: LearningModule) => number
  > = {
    title: (a, b) => a.title.localeCompare(b.title),
    hours: (a, b) => b.hours - a.hours || a.title.localeCompare(b.title),
    newest: (a, b) => b.updatedAt - a.updatedAt,
  };
  return out.sort(by[f.sort]);
}
