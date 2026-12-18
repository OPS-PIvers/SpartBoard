// Professional Learning delivery (docs/plans/PROFESSIONAL_LEARNING.md L13): Required assignments, progress and what a learner sees.
// assignmentReaches mirrors functions/src/plProgressLogic.ts, which enforces it.
import type { BuildingType } from '@/types/organization';
import {
  PART_KIND_LABELS,
  type LearningModule,
  type ModulePart,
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
  /** How a required module reopens after it is finished (L14). */
  repeat?: AssignmentRepeat;
}

export type AssignmentRepeat =
  | { kind: 'yearly'; month: number; day: number }
  | { kind: 'after'; months: number };

/** The repeat choices an author can pick: every year on a date, or some years after finishing. */
export const REPEAT_AFTER_YEARS = [1, 2, 3, 5] as const;

export function parseRepeat(raw: unknown): AssignmentRepeat | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r: Record<string, unknown> = { ...raw };
  const whole = (v: unknown, min: number, max: number) =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
      ? v
      : null;
  if (r.kind === 'yearly') {
    const month = whole(r.month, 1, 12);
    const day = whole(r.day, 1, 31);
    return month && day ? { kind: 'yearly', month, day } : undefined;
  }
  if (r.kind === 'after') {
    const months = whole(r.months, 1, 120);
    return months ? { kind: 'after', months } : undefined;
  }
  return undefined;
}

// Dates turn over at 06:00 UTC, about midnight in Minnesota, as on the server.
const DAY_START_UTC_HOUR = 6;

/** When a completion stops counting under a repeat rule; mirrors functions/src/plProgressLogic.ts. */
export function renewsAt(
  repeat: AssignmentRepeat,
  completedAt: number
): number {
  if (repeat.kind === 'after') {
    const at = new Date(completedAt);
    at.setUTCMonth(at.getUTCMonth() + repeat.months);
    return at.getTime();
  }
  const on = (year: number) => {
    const last = new Date(Date.UTC(year, repeat.month, 0)).getUTCDate();
    return Date.UTC(
      year,
      repeat.month - 1,
      Math.min(repeat.day, last),
      DAY_START_UTC_HOUR
    );
  };
  const year = new Date(completedAt).getUTCFullYear();
  return on(year) > completedAt ? on(year) : on(year + 1);
}

/** A learner's progress and soonest due date for one module across their assignments, with lapsed repeats started over. */
export function learnerCycle(
  mine: readonly LearningAssignment[],
  moduleId: string,
  progress: LearningProgress | undefined,
  now: number
): { progress: LearningProgress | undefined; dueAt: number | null } {
  let current = progress;
  const dates: number[] = [];
  for (const a of mine) {
    if (a.moduleId !== moduleId) continue;
    const cycle = assignmentCycle(a, progress, now);
    if (!cycle.progress) current = undefined;
    if (cycle.dueAt !== null) dates.push(cycle.dueAt);
  }
  return {
    progress: current,
    dueAt: dates.length > 0 ? Math.min(...dates) : null,
  };
}

/** A repeat rule in words, for the assignment list. */
export function repeatText(repeat: AssignmentRepeat): string {
  if (repeat.kind === 'yearly') {
    const date = new Date(Date.UTC(2001, repeat.month - 1, repeat.day));
    return `Repeats every year on ${date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    })}`;
  }
  const years = repeat.months / 12;
  return Number.isInteger(years)
    ? `Repeats ${years} year${years === 1 ? '' : 's'} after finishing`
    : `Repeats ${repeat.months} months after finishing`;
}

/** Where a learner is with an assignment now: a lapsed completion of a repeating one starts over, due the same time after it reopens (L14). */
export function assignmentCycle(
  a: Pick<LearningAssignment, 'repeat' | 'dueAt' | 'createdAt'>,
  progress: LearningProgress | undefined,
  now: number
): { progress: LearningProgress | undefined; dueAt: number | null } {
  if (!a.repeat || progress?.state !== 'completed' || !progress.completedAt) {
    return { progress, dueAt: a.dueAt };
  }
  const reopens = renewsAt(a.repeat, progress.completedAt);
  if (reopens > now) return { progress, dueAt: a.dueAt };
  return {
    progress: undefined,
    dueAt:
      a.dueAt === null ? null : reopens + Math.max(0, a.dueAt - a.createdAt),
  };
}

export interface PartDone {
  at: number;
  text?: string;
  score?: number;
}

export interface PartAttempts {
  used: number;
  failedAt: number;
  extra: number;
}

export interface LearningProgress {
  moduleId: string;
  state: 'in-progress' | 'completed';
  parts: Record<string, PartDone>;
  /** When the learner entered each Event Part's check-in code (L9). */
  checkedIn?: Record<string, number>;
  /** Missed-score attempts on capped Parts, and any the author gave back (L15). */
  attempts?: Record<string, PartAttempts>;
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
  const repeat = parseRepeat(d.repeat);
  return {
    id,
    moduleId: d.moduleId,
    ownerEmail: typeof d.ownerEmail === 'string' ? d.ownerEmail : '',
    positionIds: strings(d.positionIds),
    buildingIds: strings(d.buildingIds),
    emails: strings(d.emails).map((e) => e.toLowerCase()),
    dueAt: typeof d.dueAt === 'number' ? d.dueAt : null,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : 0,
    ...(repeat ? { repeat } : {}),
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
      parts[id] = {
        at: p.at,
        ...(typeof p.text === 'string' ? { text: p.text } : {}),
        ...(typeof p.score === 'number' ? { score: p.score } : {}),
      };
    }
  }
  const checkedIn: Record<string, number> = {};
  if (d.checkedIn && typeof d.checkedIn === 'object') {
    const entries: [string, unknown][] = Object.entries(d.checkedIn);
    for (const [id, at] of entries) {
      if (typeof at === 'number') checkedIn[id] = at;
    }
  }
  const attempts: Record<string, PartAttempts> = {};
  if (d.attempts && typeof d.attempts === 'object') {
    const entries: [string, unknown][] = Object.entries(d.attempts);
    for (const [id, raw] of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const a: Record<string, unknown> = { ...raw };
      const n = (v: unknown) => (typeof v === 'number' ? v : 0);
      attempts[id] = {
        used: n(a.used),
        failedAt: n(a.failedAt),
        extra: n(a.extra),
      };
    }
  }
  return {
    moduleId,
    state: d.state === 'completed' ? 'completed' : 'in-progress',
    parts,
    checkedIn,
    attempts,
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
/** The fields the Catalog reads; modules and paths both have them. */
export type CatalogItem = Pick<
  LearningModule,
  | 'title'
  | 'objective'
  | 'tags'
  | 'category'
  | 'topics'
  | 'hours'
  | 'updatedAt'
  | 'positionIds'
  | 'buildingLevels'
>;

export function catalogFits(m: CatalogItem, me: LearnerFacts): boolean {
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

/** Each Part is done, open, or locked behind an earlier Part's unmet requirement (L8); an Event is never locked, since it meets on its day. */
export function partStates(
  parts: readonly ModulePart[],
  progress: LearningProgress | undefined
): PartState[] {
  const done = progress?.parts ?? {};
  let blocked = false;
  return parts.map((p) => {
    if (done[p.id]) return 'done';
    const state: PartState = blocked && p.kind !== 'event' ? 'locked' : 'open';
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

/** The topic filter value that keeps items covering a topic the learner still needs (L19). */
export const NEEDED_TOPICS = 'needed';

/** Searches title, objective and tags, filters by the module fields (L10) and sorts. */
export function filterCatalog<T extends CatalogItem>(
  modules: readonly T[],
  f: CatalogFilters,
  neededTopics: readonly string[] = []
): T[] {
  const q = f.search.trim().toLowerCase();
  const out = modules.filter(
    (m) =>
      (!q ||
        m.title.toLowerCase().includes(q) ||
        m.objective.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q))) &&
      (!f.category || m.category === f.category) &&
      (!f.topic ||
        (f.topic === NEEDED_TOPICS
          ? m.topics.some((t) => neededTopics.includes(t))
          : m.topics.some((t) => t === f.topic))) &&
      (!f.tag || m.tags.includes(f.tag))
  );
  const by: Record<CatalogSort, (a: T, b: T) => number> = {
    title: (a, b) => a.title.localeCompare(b.title),
    hours: (a, b) => b.hours - a.hours || a.title.localeCompare(b.title),
    newest: (a, b) => b.updatedAt - a.updatedAt,
  };
  return out.sort(by[f.sort]);
}

export const PL_SESSIONS_COLLECTION = 'pl_sessions';

/** Activity Parts that open a staff session the module owns (B11). */
export const SESSION_PART_KINDS: readonly string[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
];

/** How a Part's session runs when its requirement decides it; mirrors functions/src/plProgressLogic.ts. */
export const sessionVariant = (part: ModulePart): string =>
  part.kind === 'flashcards'
    ? part.requirement.kind === 'submit'
      ? 'check'
      : 'study'
    : '';

/** The staff session made for one activity Part. */
export interface PartSession {
  kind: string;
  itemId: string;
  sessionId: string;
  variant: string;
  code: string | null;
}

export function parsePartSessions(data: unknown): Map<string, PartSession> {
  const out = new Map<string, PartSession>();
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  if (!d.parts || typeof d.parts !== 'object') return out;
  const entries: [string, unknown][] = Object.entries(d.parts);
  for (const [partId, raw] of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const e: Record<string, unknown> = { ...raw };
    if (
      typeof e.kind !== 'string' ||
      typeof e.itemId !== 'string' ||
      typeof e.sessionId !== 'string'
    ) {
      continue;
    }
    out.set(partId, {
      kind: e.kind,
      itemId: e.itemId,
      sessionId: e.sessionId,
      variant: typeof e.variant === 'string' ? e.variant : '',
      code: typeof e.code === 'string' ? e.code : null,
    });
  }
  return out;
}

/** Activity Parts with no session yet, or whose activity changed since. */
export function partsNeedingSessions(
  parts: readonly ModulePart[],
  sessions: Map<string, PartSession>
): ModulePart[] {
  return parts.filter((p) => {
    if (!SESSION_PART_KINDS.includes(p.kind) || !p.itemId) return false;
    return !sessionFits(p, sessions.get(p.id));
  });
}

/** Whether a stored session is the one the Part runs now. */
export const sessionFits = (
  part: ModulePart,
  session: PartSession | undefined
): session is PartSession =>
  !!session &&
  session.kind === part.kind &&
  session.itemId === part.itemId &&
  session.variant === sessionVariant(part);

/** Where a learner opens a Part's activity, or null when it has no session for this activity. */
export function partSessionUrl(
  part: ModulePart,
  session: PartSession | undefined,
  origin: string
): string | null {
  if (!sessionFits(part, session)) return null;
  const id = encodeURIComponent(session.sessionId);
  switch (part.kind) {
    case 'quiz':
      return session.code
        ? `${origin}/quiz?code=${encodeURIComponent(session.code)}`
        : null;
    case 'video-activity':
      return `${origin}/activity/${id}`;
    case 'guided-learning':
      return `${origin}/guided-learning/${id}`;
    case 'mini-app':
      return `${origin}/miniapp/${id}`;
    case 'flashcards':
      return `${origin}/flashcards/a/${id}?staff=1`;
    default:
      return null;
  }
}

/** Whether finishing a Part needs the learner's submitted work, not just opening it. */
export const partNeedsWork = (part: ModulePart): boolean =>
  part.requirement.kind === 'submit' || part.requirement.kind === 'score';

export interface AttemptStatus {
  /** Attempts the learner gets, counting any the author gave back; 0 is unlimited. */
  allowed: number;
  /** The attempt the learner is on next. */
  next: number;
  stuck: boolean;
  /** When the wait after a missed score ends, if it hasn't. */
  waitUntil: number | null;
}

/** Where a learner stands with a scored Part's attempt cap and wait (L15), or null when it has neither. */
export function attemptStatus(
  part: ModulePart,
  attempts: PartAttempts | undefined,
  now: number
): AttemptStatus | null {
  const req = part.requirement;
  if (req.kind !== 'score' || (!req.maxAttempts && !req.waitHours)) {
    return null;
  }
  const used = attempts?.used ?? 0;
  const allowed = req.maxAttempts
    ? req.maxAttempts + (attempts?.extra ?? 0)
    : 0;
  const ends =
    req.waitHours && attempts?.failedAt
      ? attempts.failedAt + req.waitHours * 3600_000
      : 0;
  return {
    allowed,
    next: used + 1,
    stuck: allowed > 0 && used >= allowed,
    waitUntil: ends > now ? ends : null,
  };
}

/** The requirement as a short line for the module's Part list. */
export const requirementLine = (part: ModulePart): string => {
  const req = part.requirement;
  if (part.kind === 'reflection') return 'Submit your reflection';
  if (part.kind === 'event') return 'Enter the check-in codes';
  if (part.kind === 'link') return 'Open the link';
  if (req.kind === 'score') return `Score ${req.minPercent}% or higher`;
  if (req.kind === 'submit') return 'Submit to finish';
  return 'Open to finish';
};

/** What a learner does to finish a Part, in one line. */
export const requirementText = (part: ModulePart): string => {
  const kind = PART_KIND_LABELS[part.kind];
  const req = part.requirement;
  if (part.kind === 'reflection') return 'Submit your reflection to finish.';
  if (part.kind === 'event') {
    return 'Enter the check-in and check-out codes the presenter shows.';
  }
  if (part.kind === 'link') return 'Open the link to finish.';
  if (req.kind === 'score') {
    return `Score ${req.minPercent}% or higher on this ${kind} to finish.`;
  }
  if (req.kind === 'submit') return `Submit this ${kind} to finish.`;
  return `Open this ${kind} to finish.`;
};
