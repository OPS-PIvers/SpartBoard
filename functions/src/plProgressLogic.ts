// Professional Learning progress (docs/plans/PROFESSIONAL_LEARNING.md L8, L13): who may take a module and what finishing a Part does.

export interface PlPart {
  id: string;
  kind: string;
  itemId: string;
  requirement: { kind: string; minPercent: number };
}

export interface PlModule {
  status: string;
  catalog: boolean;
  parts: PlPart[];
  version: number;
}

export interface PlAssignment {
  moduleId: string;
  positionIds: string[];
  buildingIds: string[];
  emails: string[];
}

export interface PlMember {
  email: string;
  positionId: string;
  buildingIds: string[];
}

export interface PlPartDone {
  at: number;
  text?: string;
  /** The activity's percent when the Part was checked against it. */
  score?: number;
}

/** What the learner's activity response shows: whether it was submitted, and its percent once scored. */
export interface ActivityResult {
  submitted: boolean;
  pct: number | null;
}

export interface PlProgress {
  moduleId: string;
  moduleVersion: number;
  assignmentId: string | null;
  state: 'in-progress' | 'completed';
  parts: Record<string, PlPartDone>;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
}

/** Parts a learner finishes on the Professional Learning page. */
export const SELF_SERVE_KINDS: readonly string[] = ['link', 'reflection'];
/** Activity Parts with a staff session the module owns, checked against the learner's response (B11, B12). */
export const SESSION_KINDS: readonly string[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
];
/** How a Part's session runs when its requirement decides it: a Flashcards Check takes a submission, Study doesn't. */
export const sessionVariant = (part: PlPart): string =>
  part.kind === 'flashcards'
    ? part.requirement.kind === 'submit'
      ? 'check'
      : 'study'
    : '';
/** Requirements that need the learner's response, not just opening the Part. */
export const CHECKED_REQUIREMENTS: readonly string[] = ['submit', 'score'];
export const MAX_REFLECTION = 5000;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function readModule(data: unknown): PlModule | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  const parts: PlPart[] = [];
  if (Array.isArray(d.parts)) {
    for (const raw of d.parts as unknown[]) {
      if (!raw || typeof raw !== 'object') continue;
      const p: Record<string, unknown> = { ...raw };
      if (typeof p.id !== 'string' || typeof p.kind !== 'string') continue;
      const req: Record<string, unknown> =
        p.requirement && typeof p.requirement === 'object'
          ? { ...p.requirement }
          : {};
      parts.push({
        id: p.id,
        kind: p.kind,
        itemId: typeof p.itemId === 'string' ? p.itemId : '',
        requirement: {
          kind: typeof req.kind === 'string' ? req.kind : 'none',
          minPercent: typeof req.minPercent === 'number' ? req.minPercent : 0,
        },
      });
    }
  }
  return {
    status: d.status === 'published' ? 'published' : 'draft',
    catalog: d.catalog === true,
    parts,
    version: typeof d.version === 'number' ? d.version : 1,
  };
}

export function readAssignment(data: unknown): PlAssignment | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.moduleId !== 'string') return null;
  return {
    moduleId: d.moduleId,
    positionIds: strings(d.positionIds),
    buildingIds: strings(d.buildingIds),
    emails: strings(d.emails).map((e) => e.toLowerCase()),
  };
}

/** An assignment reaches a person named in it, or one whose position and building both match its lists (an empty list matches anyone). */
export function assignmentReaches(a: PlAssignment, m: PlMember): boolean {
  if (a.emails.includes(m.email)) return true;
  if (a.positionIds.length === 0 && a.buildingIds.length === 0) return false;
  const positionOk =
    a.positionIds.length === 0 || a.positionIds.includes(m.positionId);
  const buildingOk =
    a.buildingIds.length === 0 ||
    a.buildingIds.some((b) => m.buildingIds.includes(b));
  return positionOk && buildingOk;
}

export type CompleteError =
  | 'not-found'
  | 'not-available'
  | 'not-self-serve'
  | 'locked'
  | 'text-required'
  | 'already-completed'
  | 'not-submitted'
  | 'score-pending'
  | 'score-low';

/** The progress after a learner finishes one Part, or why they can't. */
export function completePart(
  module: PlModule,
  prior: PlProgress | null,
  input: {
    moduleId: string;
    partId: string;
    text: string;
    assignmentId: string | null;
  },
  now: number,
  result: ActivityResult | null = null
): PlProgress | CompleteError {
  if (module.status !== 'published') return 'not-available';
  const index = module.parts.findIndex((p) => p.id === input.partId);
  if (index < 0) return 'not-found';
  if (prior?.state === 'completed') return 'already-completed';
  const part = module.parts[index];
  const checked =
    SESSION_KINDS.includes(part.kind) &&
    CHECKED_REQUIREMENTS.includes(part.requirement.kind);
  if (
    !SELF_SERVE_KINDS.includes(part.kind) &&
    !SESSION_KINDS.includes(part.kind)
  ) {
    return 'not-self-serve';
  }
  const done = prior?.parts ?? {};
  const gated = module.parts
    .slice(0, index)
    .some((p) => p.requirement.kind !== 'none' && !done[p.id]);
  if (gated) return 'locked';
  const text = input.text.trim().slice(0, MAX_REFLECTION);
  if (part.kind === 'reflection' && !text) return 'text-required';
  if (checked) {
    if (!result?.submitted) return 'not-submitted';
    if (part.requirement.kind === 'score') {
      if (result.pct === null) return 'score-pending';
      if (result.pct < part.requirement.minPercent) return 'score-low';
    }
  }

  const entry: PlPartDone =
    part.kind === 'reflection'
      ? { at: now, text }
      : result?.pct != null
        ? { at: now, score: result.pct }
        : { at: now };
  const parts: Record<string, PlPartDone> = { ...done, [part.id]: entry };
  const finished = module.parts.every((p) => parts[p.id]);
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: finished ? 'completed' : 'in-progress',
    parts,
    startedAt: prior?.startedAt ?? now,
    updatedAt: now,
    completedAt: finished ? now : null,
  };
}

/** A stored progress doc, or null when it is missing or unreadable. */
export function readProgress(data: unknown): PlProgress | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.moduleId !== 'string') return null;
  const parts: Record<string, PlPartDone> = {};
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
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' ? v : fallback;
  return {
    moduleId: d.moduleId,
    moduleVersion: num(d.moduleVersion, 1),
    assignmentId: typeof d.assignmentId === 'string' ? d.assignmentId : null,
    state: d.state === 'completed' ? 'completed' : 'in-progress',
    parts,
    startedAt: num(d.startedAt, 0),
    updatedAt: num(d.updatedAt, 0),
    completedAt: typeof d.completedAt === 'number' ? d.completedAt : null,
  };
}

/** Where a kind keeps a learner's work on its session, under the learner's uid. */
export const RESPONSE_PATHS: Record<string, [string, string]> = {
  quiz: ['quiz_sessions', 'responses'],
  'video-activity': ['video_activity_sessions', 'responses'],
  'guided-learning': ['guided_learning_sessions', 'responses'],
  'mini-app': ['mini_app_sessions', 'submissions'],
  flashcards: ['flashcard_sessions', 'progress'],
};

/** Kinds the gradebook scorer reads; the rest are checked by their own submitted field. */
export const SCORED_KINDS: readonly string[] = ['quiz', 'video-activity'];

/** Whether an unscored kind's response doc shows a submission: Guided Learning's finish, a Mini App or Flashcards Check submit. */
export function responseSubmitted(kind: string, response: unknown): boolean {
  if (!response || typeof response !== 'object') return false;
  const r: Record<string, unknown> = { ...response };
  const at = kind === 'guided-learning' ? r.completedAt : r.submittedAt;
  return typeof at === 'number' && at > 0;
}
