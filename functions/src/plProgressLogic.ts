// Professional Learning progress (docs/plans/PROFESSIONAL_LEARNING.md L8, L13): who may take a module and what finishing a Part does.

export interface PlPart {
  id: string;
  kind: string;
  requirement: { kind: string };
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

/** Parts a learner finishes on the Professional Learning page; activity Parts come with their sessions. */
export const SELF_SERVE_KINDS: readonly string[] = ['link', 'reflection'];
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
        requirement: {
          kind: typeof req.kind === 'string' ? req.kind : 'none',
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
  | 'already-completed';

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
  now: number
): PlProgress | CompleteError {
  if (module.status !== 'published') return 'not-available';
  const index = module.parts.findIndex((p) => p.id === input.partId);
  if (index < 0) return 'not-found';
  if (prior?.state === 'completed') return 'already-completed';
  const part = module.parts[index];
  if (!SELF_SERVE_KINDS.includes(part.kind)) return 'not-self-serve';
  const done = prior?.parts ?? {};
  const gated = module.parts
    .slice(0, index)
    .some((p) => p.requirement.kind !== 'none' && !done[p.id]);
  if (gated) return 'locked';
  const text = input.text.trim().slice(0, MAX_REFLECTION);
  if (part.kind === 'reflection' && !text) return 'text-required';

  const parts: Record<string, PlPartDone> = {
    ...done,
    [part.id]: part.kind === 'reflection' ? { at: now, text } : { at: now },
  };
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
      parts[id] =
        typeof p.text === 'string' ? { at: p.at, text: p.text } : { at: p.at };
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
