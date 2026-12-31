import type { BuildingType } from '@/types/organization';

export const PL_MODULES_COLLECTION = 'pl_modules';

export const PELSB_CATEGORIES = [
  { id: 'A', label: 'Coursework' },
  { id: 'B', label: 'Workshops and conferences' },
  { id: 'C', label: 'Staff development' },
  { id: 'D', label: 'Curriculum development' },
  { id: 'E', label: 'Peer coaching or mentorship' },
  { id: 'F', label: 'Professional service' },
  { id: 'G', label: 'Leadership' },
  { id: 'H', label: 'Diverse educational settings' },
  { id: 'I', label: 'Travel or work experience' },
] as const;
export type PelsbCategory = (typeof PELSB_CATEGORIES)[number]['id'];

export const MANDATORY_TOPICS = [
  { id: 'pbis', label: 'Positive behavior intervention' },
  { id: 'curricula', label: 'Accommodating and modifying curricula' },
  { id: 'reading', label: 'Reading preparation' },
  { id: 'mental-health', label: 'Mental illness warning signs' },
  { id: 'suicide', label: 'Suicide prevention' },
  { id: 'english-learners', label: 'English learners' },
  { id: 'cultural', label: 'Cultural competency' },
  { id: 'american-indian', label: 'American Indian history and culture' },
] as const;
export type MandatoryTopic = (typeof MANDATORY_TOPICS)[number]['id'];

export const MODULE_FORMATS = [
  { id: 'online', label: 'Online' },
  { id: 'in-person', label: 'In person' },
  { id: 'mixed', label: 'Mixed' },
] as const;
export type ModuleFormat = (typeof MODULE_FORMATS)[number]['id'];

export const BUILDING_LEVELS: readonly { id: BuildingType; label: string }[] = [
  { id: 'elementary', label: 'Elementary' },
  { id: 'middle', label: 'Middle' },
  { id: 'high', label: 'High' },
  { id: 'other', label: 'Other' },
];

export type ActivityPartKind =
  'quiz' | 'video-activity' | 'guided-learning' | 'mini-app' | 'flashcards';
export type StaffPartKind =
  'link' | 'upload' | 'reflection' | 'event' | 'feedback';
export type PartKind = ActivityPartKind | StaffPartKind;

export const ACTIVITY_PART_KINDS: readonly ActivityPartKind[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
];
export const STAFF_PART_KINDS: readonly StaffPartKind[] = [
  'link',
  'upload',
  'reflection',
  'event',
  'feedback',
];

export const PART_KIND_LABELS: Record<PartKind, string> = {
  quiz: 'Quiz',
  'video-activity': 'Video Activity',
  'guided-learning': 'Guided Learning',
  'mini-app': 'Mini App',
  flashcards: 'Flashcards',
  link: 'Link',
  upload: 'Upload',
  reflection: 'Reflection',
  event: 'Event',
  feedback: 'Feedback form',
};

export interface RequirementOptions {
  view: boolean;
  submit: boolean;
  score: boolean;
}
export const REQUIREMENT_OPTIONS: Record<PartKind, RequirementOptions> = {
  quiz: { view: false, submit: true, score: true },
  'video-activity': { view: true, submit: true, score: true },
  'guided-learning': { view: true, submit: true, score: false },
  'mini-app': { view: true, submit: true, score: false },
  flashcards: { view: true, submit: true, score: false },
  link: { view: true, submit: false, score: false },
  upload: { view: false, submit: true, score: false },
  reflection: { view: false, submit: true, score: false },
  event: { view: false, submit: true, score: false },
  feedback: { view: false, submit: true, score: false },
};

export type PartRequirement =
  | { kind: 'none' }
  | { kind: 'view' }
  | { kind: 'submit' }
  | {
      kind: 'score';
      minPercent: number;
      maxAttempts?: number;
      waitHours?: number;
    };

export const ATTEMPT_CHOICES = [0, 1, 2, 3, 4, 5] as const;
export const WAIT_HOUR_CHOICES = [0, 1, 4, 24, 48, 72] as const;

export interface FeedbackStatement {
  id: string;
  text: string;
}

export const MAX_STATEMENTS = 10;
export const MAX_STATEMENT_TEXT = 200;
export const RATING_CHOICES = [1, 2, 3, 4, 5] as const;
export const MAX_RATING = 5;

export interface ModulePart {
  id: string;
  kind: PartKind;
  title: string;
  itemId?: string;
  url?: string;
  prompt?: string;
  statements?: FeedbackStatement[];
  requirement: PartRequirement;
}

export type ModuleStatus = 'draft' | 'published';

export interface LearningModule {
  id: string;
  ownerEmail: string;
  ownerName: string;
  title: string;
  objective: string;
  hours: number;
  minMinutes: number;
  category: PelsbCategory | '';
  topics: MandatoryTopic[];
  format: ModuleFormat;
  positionIds: string[];
  buildingLevels: BuildingType[];
  tags: string[];
  parts: ModulePart[];
  status: ModuleStatus;
  catalog: boolean;
  staffLink?: boolean;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export const MAX_PARTS = 20;
export const MAX_TITLE = 120;
export const MAX_TEXT = 1000;
export const MAX_HOURS = 100;

export function requirementAllowed(
  kind: PartKind,
  req: PartRequirement
): boolean {
  return (
    req.kind === 'none' ||
    REQUIREMENT_OPTIONS[kind][req.kind === 'score' ? 'score' : req.kind]
  );
}

const str = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

const num = (v: unknown, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : min;

function pick<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(v)) return [];
  const out = new Set<T>();
  for (const x of v as unknown[]) {
    const known = allowed.find((a) => a === x);
    if (known) out.add(known);
  }
  return Array.from(out);
}

const ALL_PART_KINDS: readonly PartKind[] = [
  ...ACTIVITY_PART_KINDS,
  ...STAFF_PART_KINDS,
];

export function isActivityKind(kind: PartKind): kind is ActivityPartKind {
  return ACTIVITY_PART_KINDS.some((k) => k === kind);
}

function parseRequirement(kind: PartKind, raw: unknown): PartRequirement {
  const r = (raw ?? {}) as {
    kind?: unknown;
    minPercent?: unknown;
    maxAttempts?: unknown;
    waitHours?: unknown;
  };
  let req: PartRequirement = { kind: 'none' };
  if (r.kind === 'view' || r.kind === 'submit') req = { kind: r.kind };
  if (r.kind === 'score') {
    const attempts = Math.round(num(r.maxAttempts, 0, 10));
    const wait = Math.round(num(r.waitHours, 0, 168));
    req = {
      kind: 'score',
      minPercent: Math.round(num(r.minPercent, 1, 100)),
      ...(attempts ? { maxAttempts: attempts } : {}),
      ...(wait ? { waitHours: wait } : {}),
    };
  }
  return requirementAllowed(kind, req) ? req : { kind: 'none' };
}

function parseStatements(raw: unknown): FeedbackStatement[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, FeedbackStatement>();
  for (const item of raw as unknown[]) {
    const s = (item ?? {}) as Record<string, unknown>;
    const id = str(s.id, 40);
    const text = str(s.text, MAX_STATEMENT_TEXT);
    if (id && text && !out.has(id)) out.set(id, { id, text });
  }
  return Array.from(out.values()).slice(0, MAX_STATEMENTS);
}

function parsePart(raw: unknown): ModulePart | null {
  const p = (raw ?? {}) as Record<string, unknown>;
  const id = str(p.id, 40);
  const kind = ALL_PART_KINDS.find((k) => k === p.kind);
  if (!id || !kind) return null;
  const part: ModulePart = {
    id,
    kind,
    title: str(p.title, MAX_TITLE),
    requirement: parseRequirement(kind, p.requirement),
  };
  const itemId = str(p.itemId, 200);
  if (itemId) part.itemId = itemId;
  const url = str(p.url, 2000);
  if (url) part.url = url;
  const prompt = str(p.prompt, MAX_TEXT);
  if (prompt) part.prompt = prompt;
  if (kind === 'feedback') part.statements = parseStatements(p.statements);
  return part;
}

export function parseModule(id: string, data: unknown): LearningModule {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  const seen = new Set<string>();
  const parts: ModulePart[] = [];
  if (Array.isArray(d.parts)) {
    for (const raw of d.parts as unknown[]) {
      const part = parsePart(raw);
      if (!part || seen.has(part.id)) continue;
      seen.add(part.id);
      parts.push(part);
    }
  }
  const category: PelsbCategory | '' =
    PELSB_CATEGORIES.find((c) => c.id === d.category)?.id ?? '';
  const format: ModuleFormat =
    MODULE_FORMATS.find((f) => f.id === d.format)?.id ?? 'online';
  return {
    id,
    ownerEmail: str(d.ownerEmail, 200).toLowerCase(),
    ownerName: str(d.ownerName, MAX_TITLE),
    title: str(d.title, MAX_TITLE),
    objective: str(d.objective, MAX_TEXT),
    hours: Math.round(num(d.hours, 0, MAX_HOURS) * 4) / 4,
    minMinutes: Math.round(num(d.minMinutes, 0, MAX_HOURS * 60)),
    category,
    topics: pick(
      d.topics,
      MANDATORY_TOPICS.map((t) => t.id)
    ),
    format,
    positionIds: Array.isArray(d.positionIds)
      ? Array.from(
          new Set(
            (d.positionIds as unknown[]).filter(
              (x): x is string => typeof x === 'string' && x !== ''
            )
          )
        )
      : [],
    buildingLevels: pick(
      d.buildingLevels,
      BUILDING_LEVELS.map((b) => b.id)
    ),
    tags: Array.isArray(d.tags)
      ? Array.from(
          new Set((d.tags as unknown[]).map((t) => str(t, 60)).filter(Boolean))
        )
      : [],
    parts: parts.slice(0, MAX_PARTS),
    status: d.status === 'published' ? 'published' : 'draft',
    catalog: d.catalog === true,
    ...(d.staffLink === true ? { staffLink: true } : {}),
    version: Math.round(num(d.version, 1, Number.MAX_SAFE_INTEGER)),
    createdAt: num(d.createdAt, 0, Number.MAX_SAFE_INTEGER),
    updatedAt: num(d.updatedAt, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function newModule(
  id: string,
  ownerEmail: string,
  ownerName: string,
  now: number
): LearningModule {
  return {
    id,
    ownerEmail: ownerEmail.toLowerCase(),
    ownerName,
    title: '',
    objective: '',
    hours: 1,
    minMinutes: 0,
    category: '',
    topics: [],
    format: 'online',
    positionIds: [],
    buildingLevels: [],
    tags: [],
    parts: [],
    status: 'draft',
    catalog: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

export function moduleProblems(m: LearningModule): string[] {
  const out: string[] = [];
  if (!m.title) out.push('Add a title.');
  if (m.hours <= 0) out.push('Set the hours.');
  m.parts.forEach((p, i) => {
    const n = i + 1;
    if (isActivityKind(p.kind) && !p.itemId)
      out.push(`Part ${n} needs an activity.`);
    if (p.kind === 'link' && !/^https:\/\/\S+$/i.test(p.url ?? ''))
      out.push(`Part ${n} needs a link that starts with https://.`);
    if ((p.kind === 'reflection' || p.kind === 'upload') && !p.prompt)
      out.push(`Part ${n} needs a prompt.`);
    if (p.kind === 'feedback') {
      const texts = (p.statements ?? []).map((s) => s.text.trim());
      if (!texts.some(Boolean)) out.push(`Part ${n} needs a statement.`);
      else if (!texts.every(Boolean))
        out.push(`Part ${n} has an empty statement.`);
    }
  });
  return out;
}

export const toggle = <T extends string>(
  list: readonly T[],
  allowed: readonly T[],
  id: string,
  on: boolean
): T[] => {
  const known = allowed.find((a) => a === id);
  const rest = list.filter((x) => x !== known);
  return known && on ? [...rest, known] : rest;
};
