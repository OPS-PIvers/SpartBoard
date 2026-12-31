import { PL_MAX_HOURS } from './plAuthoring';
import { stringsIn } from './utils/guards';
import type { PlLearner } from './plProgress';

export interface PlStatement {
  id: string;
  text: string;
}

export interface PlPart {
  id: string;
  kind: string;
  itemId: string;
  statements?: PlStatement[];
  requirement: {
    kind: string;
    minPercent: number;
    maxAttempts?: number;
    waitHours?: number;
  };
}

export interface PlModule {
  status: string;
  catalog: boolean;
  parts: PlPart[];
  version: number;
  staffLink?: boolean;
  minMinutes?: number;
}

export type PlRepeat =
  | { kind: 'yearly'; month: number; day: number }
  | { kind: 'after'; months: number };

export interface PlAssignment {
  moduleId: string;
  positionIds: string[];
  buildingIds: string[];
  emails: string[];
  repeat?: PlRepeat;
}

export function readRepeat(raw: unknown): PlRepeat | undefined {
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

const DAY_START_UTC_HOUR = 6;

export function renewsAt(repeat: PlRepeat, completedAt: number): number {
  const done = new Date(completedAt);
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
  const year = done.getUTCFullYear();
  return on(year) > completedAt ? on(year) : on(year + 1);
}

export function currentCycle(
  prior: PlProgress | null,
  repeats: readonly PlRepeat[],
  now: number
): PlProgress | null {
  if (prior?.state !== 'completed' || !prior.completedAt) return prior;
  const done = prior.completedAt;
  return repeats.some((r) => renewsAt(r, done) <= now) ? null : prior;
}

export const cycleOf = (
  data: unknown,
  repeats: readonly PlRepeat[],
  now: number,
  assignmentId: string | null
): PlProgress | null => {
  const prior = readProgress(data);
  const current = currentCycle(prior, repeats, now);
  return current ?? (prior ? cycleSeed(prior, now, assignmentId) : null);
};

export interface PlMember {
  email: string;
  positionId: string;
  buildingIds: string[];
}

export interface PlUpload {
  id: string;
  name: string;
  size: number;
}

export interface PlPartDone {
  at: number;
  text?: string;
  score?: number;
  file?: PlUpload;
  ratings?: Record<string, number>;
}

export const MAX_STATEMENTS = 10;
export const MAX_STATEMENT_TEXT = 200;
export const MAX_RATING = 5;

export function readStatements(raw: unknown): PlStatement[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, PlStatement>();
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const s: Record<string, unknown> = { ...item };
    const id = typeof s.id === 'string' ? s.id.trim() : '';
    const text =
      typeof s.text === 'string'
        ? s.text.trim().slice(0, MAX_STATEMENT_TEXT).trim()
        : '';
    if (id && id.length <= 40 && text && !out.has(id))
      out.set(id, { id, text });
  }
  return [...out.values()].slice(0, MAX_STATEMENTS);
}

const isRating = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_RATING;

export function readRatings(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  const entries: [string, unknown][] = Object.entries(raw);
  return Object.fromEntries(
    entries.filter((e): e is [string, number] => isRating(e[1]))
  );
}

function ratingsFor(part: PlPart, raw: unknown): Record<string, number> | null {
  const given = new Map(Object.entries(readRatings(raw)));
  const out: [string, number][] = [];
  for (const { id } of part.statements ?? []) {
    const value = given.get(id);
    if (value === undefined) return null;
    out.push([id, value]);
  }
  return Object.fromEntries(out);
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
export const MAX_UPLOAD_NAME = 200;
const DRIVE_FILE_ID = /^[A-Za-z0-9_-]{15,128}$/;

export function readUpload(raw: unknown): PlUpload | null {
  if (!raw || typeof raw !== 'object') return null;
  const f: Record<string, unknown> = { ...raw };
  if (typeof f.id !== 'string' || !DRIVE_FILE_ID.test(f.id)) return null;
  const name =
    typeof f.name === 'string'
      ? f.name.trim().slice(0, MAX_UPLOAD_NAME).trim()
      : '';
  const size = f.size;
  if (
    !name ||
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size <= 0 ||
    size > MAX_UPLOAD_BYTES
  ) {
    return null;
  }
  return { id: f.id, name, size };
}

export interface ActivityResult {
  submitted: boolean;
  pct: number | null;
  attempt?: number | null;
  submittedAt?: number | null;
}

export interface PlAttempts {
  used: number;
  failedAt: number;
  extra: number;
  base?: number;
  passed?: boolean;
}

export interface PlProgress {
  moduleId: string;
  moduleVersion: number;
  assignmentId: string | null;
  state: 'in-progress' | 'completed';
  parts: Record<string, PlPartDone>;
  checkedIn?: Record<string, number>;
  attempts?: Record<string, PlAttempts>;
  cycleFrom?: number;
  openedAt?: number;
  completesAt?: number;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
}

export function cycleSeed(
  prior: PlProgress,
  now: number,
  assignmentId: string | null
): PlProgress {
  const attempts: Record<string, PlAttempts> = {};
  const ids = new Set([
    ...Object.keys(prior.attempts ?? {}),
    ...Object.entries(prior.parts)
      .filter(([, p]) => typeof p.score === 'number')
      .map(([id]) => id),
  ]);
  for (const id of ids) {
    const a = prior.attempts?.[id];
    const unrecordedPass = !!prior.parts[id] && !a?.passed;
    attempts[id] = {
      used: 0,
      failedAt: 0,
      extra: 0,
      base: (a?.base ?? 0) + (a?.used ?? 0) + (unrecordedPass ? 1 : 0),
    };
  }
  return {
    moduleId: prior.moduleId,
    moduleVersion: prior.moduleVersion,
    assignmentId,
    state: 'in-progress',
    parts: {},
    ...(Object.keys(attempts).length ? { attempts } : {}),
    cycleFrom: prior.completedAt ?? prior.updatedAt,
    startedAt: now,
    updatedAt: now,
    completedAt: null,
  };
}

export const SELF_SERVE_KINDS: readonly string[] = [
  'link',
  'reflection',
  'upload',
  'event',
  'feedback',
];
export const SESSION_KINDS: readonly string[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
];
export const sessionVariant = (part: PlPart): string =>
  part.kind === 'flashcards'
    ? part.requirement.kind === 'submit'
      ? 'check'
      : 'study'
    : '';
export const CHECKED_REQUIREMENTS: readonly string[] = ['submit', 'score'];
export const MAX_REFLECTION = 5000;

export const MAX_ATTEMPTS = 10;
export const MAX_WAIT_HOURS = 168;
export const MAX_MIN_MINUTES = PL_MAX_HOURS * 60;
const wholeIn = (v: unknown, max: number): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(0, Math.round(v)))
    : 0;

export const attemptLimits = (maxAttempts: unknown, waitHours: unknown) => {
  const a = wholeIn(maxAttempts, MAX_ATTEMPTS);
  const w = wholeIn(waitHours, MAX_WAIT_HOURS);
  return { ...(a ? { maxAttempts: a } : {}), ...(w ? { waitHours: w } : {}) };
};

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
        ...(p.kind === 'feedback'
          ? { statements: readStatements(p.statements) }
          : {}),
        requirement: {
          kind: typeof req.kind === 'string' ? req.kind : 'none',
          minPercent: typeof req.minPercent === 'number' ? req.minPercent : 0,
          ...attemptLimits(req.maxAttempts, req.waitHours),
        },
      });
    }
  }
  const minMinutes = wholeIn(d.minMinutes, MAX_MIN_MINUTES);
  return {
    status: d.status === 'published' ? 'published' : 'draft',
    catalog: d.catalog === true,
    parts,
    version: typeof d.version === 'number' ? d.version : 1,
    ...(d.staffLink === true ? { staffLink: true } : {}),
    ...(minMinutes > 0 ? { minMinutes } : {}),
  };
}

export function readAssignment(data: unknown): PlAssignment | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.moduleId !== 'string') return null;
  const repeat = readRepeat(d.repeat);
  return {
    moduleId: d.moduleId,
    positionIds: stringsIn(d.positionIds),
    buildingIds: stringsIn(d.buildingIds),
    emails: stringsIn(d.emails).map((e) => e.toLowerCase()),
    ...(repeat ? { repeat } : {}),
  };
}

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
  | 'file-required'
  | 'ratings-required'
  | 'already-completed'
  | 'not-submitted'
  | 'score-pending'
  | 'score-low'
  | 'not-checked-in'
  | 'stuck'
  | 'too-soon';

export const completesAtOf = (
  module: PlModule,
  prior: PlProgress | null,
  now: number
): number =>
  (prior?.openedAt ?? (prior?.startedAt || now)) +
  (module.minMinutes ?? 0) * 60_000;

const kept = (prior: PlProgress | null) => ({
  ...(prior?.checkedIn ? { checkedIn: prior.checkedIn } : {}),
  ...(prior?.cycleFrom !== undefined ? { cycleFrom: prior.cycleFrom } : {}),
  ...(prior?.openedAt !== undefined ? { openedAt: prior.openedAt } : {}),
});

export const isHeld = (progress: PlProgress | null): boolean =>
  progress?.state === 'in-progress' && progress.completesAt !== undefined;

export function heldUntil(
  module: PlModule,
  prior: PlProgress | null,
  now: number
): PlProgress | null {
  if (!prior || !isHeld(prior)) return null;
  if (!module.parts.every((p) => prior.parts[p.id])) {
    const rest: PlProgress = { ...prior, updatedAt: now };
    delete rest.completesAt;
    return rest;
  }
  const completesAt = completesAtOf(module, prior, now);
  return completesAt === prior.completesAt
    ? null
    : { ...prior, completesAt, updatedAt: now };
}

export function dueCompletion(
  module: PlModule,
  prior: PlProgress | null,
  now: number
): PlProgress | null {
  if (
    module.status !== 'published' ||
    !prior ||
    prior.state !== 'in-progress' ||
    module.parts.length === 0 ||
    !module.parts.every((p) => prior.parts[p.id]) ||
    completesAtOf(module, prior, now) > now
  ) {
    return null;
  }
  const rest: PlProgress = { ...prior };
  delete rest.completesAt;
  const lastPart = Math.max(...Object.values(prior.parts).map((p) => p.at));
  return {
    ...rest,
    moduleVersion: module.version,
    state: 'completed',
    startedAt: prior.startedAt || now,
    updatedAt: now,
    completedAt: Math.min(
      now,
      Math.max(completesAtOf(module, prior, now), lastPart)
    ),
  };
}

export function openedCycle(
  module: PlModule,
  stored: unknown,
  repeats: readonly PlRepeat[],
  now: number,
  input: { moduleId: string; assignmentId: string | null }
): PlProgress | null {
  if (module.status !== 'published') return null;
  const prior = readProgress(stored);
  if (currentCycle(prior, repeats, now)) return null;
  if (prior) {
    return {
      ...cycleSeed(prior, now, input.assignmentId),
      openedAt: now,
      startedAt: 0,
    };
  }
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: input.assignmentId,
    state: 'in-progress',
    parts: {},
    openedAt: now,
    startedAt: 0,
    updatedAt: now,
    completedAt: null,
  };
}

export function completePart(
  module: PlModule,
  prior: PlProgress | null,
  input: {
    moduleId: string;
    partId: string;
    text: string;
    file?: PlUpload | null;
    ratings?: unknown;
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
  const gated =
    part.kind !== 'event' &&
    module.parts
      .slice(0, index)
      .some((p) => p.requirement.kind !== 'none' && !done[p.id]);
  if (gated) return 'locked';
  if (part.kind === 'event' && !prior?.checkedIn?.[part.id]) {
    return 'not-checked-in';
  }
  const text = input.text.trim().slice(0, MAX_REFLECTION);
  if (part.kind === 'reflection' && !text) return 'text-required';
  if (part.kind === 'upload' && !input.file) return 'file-required';
  const ratings =
    part.kind === 'feedback' ? ratingsFor(part, input.ratings) : undefined;
  if (ratings === null) return 'ratings-required';
  if (checked) {
    if (!result?.submitted) return 'not-submitted';
    if (
      prior?.cycleFrom !== undefined &&
      (result.submittedAt ?? 0) <= prior.cycleFrom
    ) {
      return 'not-submitted';
    }
    const capped = attemptsCheck(part, prior, result);
    if (capped) return capped;
    if (part.requirement.kind === 'score') {
      if (result.pct === null) return 'score-pending';
      if (result.pct < part.requirement.minPercent) return 'score-low';
    }
  }

  const entry: PlPartDone =
    part.kind === 'reflection'
      ? { at: now, text }
      : part.kind === 'upload' && input.file
        ? { at: now, file: input.file }
        : ratings
          ? { at: now, ratings }
          : result?.pct != null
            ? { at: now, score: result.pct }
            : { at: now };
  const parts: Record<string, PlPartDone> = { ...done, [part.id]: entry };
  const attempts =
    checked && typeof result?.attempt === 'number' && result.attempt > 0
      ? {
          ...prior?.attempts,
          [part.id]: attemptEntry(
            prior,
            part.id,
            attemptNumber(prior, part.id, result),
            prior?.attempts?.[part.id]?.failedAt ?? 0,
            true
          ),
        }
      : prior?.attempts;
  const allDone = module.parts.every((p) => parts[p.id]);
  const completesAt = completesAtOf(module, prior, now);
  const waiting = allDone && completesAt > now;
  const finished = allDone && !waiting;
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: finished ? 'completed' : 'in-progress',
    parts,
    ...kept(prior),
    ...(attempts ? { attempts } : {}),
    ...(waiting ? { completesAt } : {}),
    startedAt: prior?.startedAt || now,
    updatedAt: now,
    completedAt: finished ? now : null,
  };
}

export const attemptsAllowed = (
  part: PlPart,
  prior: PlProgress | null
): number =>
  (part.requirement.maxAttempts ?? 0) > 0
    ? (part.requirement.maxAttempts ?? 0) +
      (prior?.attempts?.[part.id]?.extra ?? 0)
    : 0;

const attemptEntry = (
  prior: PlProgress | null,
  partId: string,
  used: number,
  failedAt: number,
  passed = false
): PlAttempts => {
  const kept = prior?.attempts?.[partId];
  return {
    used,
    failedAt,
    extra: kept?.extra ?? 0,
    ...(kept?.base ? { base: kept.base } : {}),
    ...(passed ? { passed } : {}),
  };
};

export function attemptNumber(
  prior: PlProgress | null,
  partId: string,
  result: ActivityResult
): number {
  const kept = prior?.attempts?.[partId];
  const counted = kept?.used ?? 0;
  if (typeof result.attempt === 'number' && result.attempt > 0) {
    return Math.max(result.attempt - (kept?.base ?? 0), counted, 1);
  }
  const same =
    !!kept &&
    typeof result.submittedAt === 'number' &&
    result.submittedAt === kept.failedAt;
  return same ? counted : counted + 1;
}

export function attemptsCheck(
  part: PlPart,
  prior: PlProgress | null,
  result: ActivityResult
): 'stuck' | 'too-soon' | null {
  if (part.requirement.kind !== 'score') return null;
  const allowed = attemptsAllowed(part, prior);
  if (allowed > 0 && attemptNumber(prior, part.id, result) > allowed) {
    return 'stuck';
  }
  const failedAt = prior?.attempts?.[part.id]?.failedAt ?? 0;
  const waitMs = (part.requirement.waitHours ?? 0) * 3600_000;
  if (
    waitMs > 0 &&
    failedAt > 0 &&
    typeof result.submittedAt === 'number' &&
    result.submittedAt > failedAt &&
    result.submittedAt < failedAt + waitMs
  ) {
    return 'too-soon';
  }
  return null;
}

export function failedAttempt(
  prior: PlProgress | null,
  input: { moduleId: string; partId: string; assignmentId: string | null },
  module: PlModule,
  result: ActivityResult,
  now: number
): PlProgress {
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: 'in-progress',
    parts: prior?.parts ?? {},
    ...kept(prior),
    ...(prior?.completesAt !== undefined
      ? { completesAt: prior.completesAt }
      : {}),
    attempts: {
      ...prior?.attempts,
      [input.partId]: attemptEntry(
        prior,
        input.partId,
        attemptNumber(prior, input.partId, result),
        result.submittedAt ?? now
      ),
    },
    startedAt: prior?.startedAt || now,
    updatedAt: now,
    completedAt: null,
  };
}

export const isStuck = (part: PlPart, progress: PlProgress | null): boolean => {
  const allowed = attemptsAllowed(part, progress);
  return (
    allowed > 0 &&
    !progress?.parts[part.id] &&
    (progress?.attempts?.[part.id]?.used ?? 0) >= allowed
  );
};

export function grantAttempt(
  module: PlModule,
  partId: string,
  prior: PlProgress | null,
  now: number
): PlProgress | 'not-found' | 'not-stuck' {
  const part = module.parts.find((p) => p.id === partId);
  if (!part) return 'not-found';
  if (!prior || !isStuck(part, prior)) return 'not-stuck';
  const kept = prior.attempts?.[partId] ?? { used: 0, failedAt: 0, extra: 0 };
  return {
    ...prior,
    attempts: {
      ...prior.attempts,
      [partId]: { ...kept, extra: kept.extra + 1 },
    },
    updatedAt: now,
  };
}

export function checkInEvent(
  module: PlModule,
  prior: PlProgress | null,
  input: { moduleId: string; partId: string; assignmentId: string | null },
  now: number
): PlProgress | CompleteError {
  if (module.status !== 'published') return 'not-available';
  const part = module.parts.find((p) => p.id === input.partId);
  if (!part) return 'not-found';
  if (part.kind !== 'event') return 'not-self-serve';
  if (prior?.state === 'completed') return 'already-completed';
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: 'in-progress',
    parts: prior?.parts ?? {},
    ...kept(prior),
    ...(prior?.attempts ? { attempts: prior.attempts } : {}),
    checkedIn: { ...prior?.checkedIn, [part.id]: now },
    startedAt: prior?.startedAt || now,
    updatedAt: now,
    completedAt: null,
  };
}

export const EVENT_CODE_LENGTH = 6;

export function eventStage(
  codes: { checkIn: string; checkOut: string } | null,
  typed: string
): 'in' | 'out' | null {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!codes || code.length !== EVENT_CODE_LENGTH) return null;
  if (code === codes.checkIn) return 'in';
  if (code === codes.checkOut) return 'out';
  return null;
}

export function readEventCodes(
  data: unknown,
  partId: string
): { checkIn: string; checkOut: string } | null {
  if (!data || typeof data !== 'object') return null;
  const raw: unknown = (data as Record<string, unknown>)[partId];
  if (!raw || typeof raw !== 'object') return null;
  const e: Record<string, unknown> = { ...raw };
  return typeof e.checkIn === 'string' && typeof e.checkOut === 'string'
    ? { checkIn: e.checkIn, checkOut: e.checkOut }
    : null;
}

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
      const file = readUpload(p.file);
      const ratings = readRatings(p.ratings);
      parts[id] = {
        at: p.at,
        ...(typeof p.text === 'string' ? { text: p.text } : {}),
        ...(typeof p.score === 'number' ? { score: p.score } : {}),
        ...(file ? { file } : {}),
        ...(Object.keys(ratings).length ? { ratings } : {}),
      };
    }
  }
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' ? v : fallback;
  const checkedIn: Record<string, number> = {};
  if (d.checkedIn && typeof d.checkedIn === 'object') {
    const entries: [string, unknown][] = Object.entries(d.checkedIn);
    for (const [id, at] of entries) {
      if (typeof at === 'number') checkedIn[id] = at;
    }
  }
  const attempts: Record<string, PlAttempts> = {};
  if (d.attempts && typeof d.attempts === 'object') {
    const entries: [string, unknown][] = Object.entries(d.attempts);
    for (const [id, raw] of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const t: Record<string, unknown> = { ...raw };
      attempts[id] = {
        used: num(t.used, 0),
        failedAt: num(t.failedAt, 0),
        extra: num(t.extra, 0),
        ...(typeof t.base === 'number' && t.base > 0 ? { base: t.base } : {}),
        ...(t.passed === true ? { passed: true } : {}),
      };
    }
  }
  return {
    moduleId: d.moduleId,
    moduleVersion: num(d.moduleVersion, 1),
    assignmentId: typeof d.assignmentId === 'string' ? d.assignmentId : null,
    state: d.state === 'completed' ? 'completed' : 'in-progress',
    parts,
    ...(Object.keys(checkedIn).length ? { checkedIn } : {}),
    ...(Object.keys(attempts).length ? { attempts } : {}),
    ...(typeof d.cycleFrom === 'number' ? { cycleFrom: d.cycleFrom } : {}),
    ...(typeof d.openedAt === 'number' ? { openedAt: d.openedAt } : {}),
    ...(typeof d.completesAt === 'number'
      ? { completesAt: d.completesAt }
      : {}),
    startedAt: num(d.startedAt, 0),
    updatedAt: num(d.updatedAt, 0),
    completedAt: typeof d.completedAt === 'number' ? d.completedAt : null,
  };
}

export const RESPONSE_PATHS: Record<string, [string, string]> = {
  quiz: ['quiz_sessions', 'responses'],
  'video-activity': ['video_activity_sessions', 'responses'],
  'guided-learning': ['guided_learning_sessions', 'responses'],
  'mini-app': ['mini_app_sessions', 'submissions'],
  flashcards: ['flashcard_sessions', 'progress'],
};

export const SCORED_KINDS: readonly string[] = ['quiz', 'video-activity'];

export function responseSubmittedAt(
  kind: string,
  response: unknown
): number | null {
  if (!response || typeof response !== 'object') return null;
  const r: Record<string, unknown> = { ...response };
  const at = kind === 'guided-learning' ? r.completedAt : r.submittedAt;
  return typeof at === 'number' && at > 0 ? at : null;
}

export const responseSubmitted = (kind: string, response: unknown): boolean =>
  responseSubmittedAt(kind, response) !== null;

export const FRESH_KINDS: readonly string[] = [
  'guided-learning',
  'mini-app',
  'flashcards',
];

export function staleResponse(
  module: PlModule,
  prior: PlProgress | null,
  partId: string,
  response: unknown
): boolean {
  const part = module.parts.find((p) => p.id === partId);
  if (
    !part ||
    !FRESH_KINDS.includes(part.kind) ||
    !CHECKED_REQUIREMENTS.includes(part.requirement.kind) ||
    prior?.cycleFrom === undefined ||
    prior.state === 'completed' ||
    prior.parts[partId]
  ) {
    return false;
  }
  const at = responseSubmittedAt(part.kind, response);
  return at !== null && at <= prior.cycleFrom;
}

export interface PlModuleInfo {
  title: string;
  hours: number;
  category: string;
  topics: string[];
  objective: string;
  sponsor: string;
}

export function readModuleInfo(data: unknown): PlModuleInfo {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    title: text(d.title),
    hours: typeof d.hours === 'number' && d.hours > 0 ? d.hours : 0,
    category: text(d.category),
    topics: stringsIn(d.topics),
    objective: text(d.objective),
    sponsor: text(d.ownerName),
  };
}

export const PL_PROVIDER = 'Orono Public Schools';
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 12;
export const CODE_ALPHABET_SIZE = CODE_ALPHABET.length;

export function certificateCode(bytes: Uint8Array): string {
  if (bytes.length < CODE_LENGTH) throw new Error('Not enough random bytes.');
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function eventCode(bytes: Uint8Array): string {
  if (bytes.length < EVENT_CODE_LENGTH)
    throw new Error('Not enough random bytes.');
  let out = '';
  for (let i = 0; i < EVENT_CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function moduleScore(progress: PlProgress): number | null {
  const scores = Object.values(progress.parts)
    .map((p) => p.score)
    .filter((s): s is number => typeof s === 'number');
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

export function completionDocs(
  info: PlModuleInfo,
  progress: PlProgress,
  person: PlLearner,
  code: string
): {
  record: Record<string, unknown>;
  certificate: Record<string, unknown>;
} | null {
  if (progress.state !== 'completed' || progress.completedAt === null) {
    return null;
  }
  const shared = {
    participant: person.name || person.email,
    title: info.title,
    provider: PL_PROVIDER,
    hours: info.hours,
    category: info.category,
    topics: info.topics,
    objective: info.objective,
    sponsor: info.sponsor,
    completedAt: progress.completedAt,
  };
  return {
    record: {
      ...shared,
      email: person.email,
      uid: person.uid,
      moduleId: progress.moduleId,
      moduleVersion: progress.moduleVersion,
      assignmentId: progress.assignmentId,
      startedAt: progress.startedAt,
      score: moduleScore(progress),
      certificateCode: code,
    },
    certificate: { ...shared, code },
  };
}

export const SOURCE_ID_FIELDS: Record<string, string> = {
  quiz: 'quizId',
  'video-activity': 'activityId',
  'guided-learning': 'setId',
  'mini-app': 'appId',
  flashcards: 'setId',
};

export const FOLD_PART_ID = 'activity';
export const foldModuleId = (kind: string, sessionId: string): string =>
  `staff-${kind}-${sessionId}`;

export function isFoldedModule(moduleId: string, sessions: unknown): boolean {
  const rec = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' ? { ...v } : {};
  const e = rec(rec(rec(sessions).parts)[FOLD_PART_ID]);
  return (
    typeof e.kind === 'string' &&
    typeof e.sessionId === 'string' &&
    foldModuleId(e.kind, e.sessionId) === moduleId
  );
}

function foldRequirement(kind: string, s: Record<string, unknown>): string {
  if (kind === 'guided-learning') {
    return s.assignmentMode === 'submissions' ? 'submit' : 'view';
  }
  if (kind === 'mini-app')
    return s.submissionsEnabled === true ? 'submit' : 'view';
  if (kind === 'flashcards') return s.kind === 'check' ? 'submit' : 'view';
  return 'submit';
}

export function foldSession(
  kind: string,
  sessionId: string,
  session: unknown,
  owner: { email: string; name: string },
  now: number
): {
  moduleId: string;
  module: Record<string, unknown>;
  entry: Record<string, unknown>;
} | null {
  if (!session || typeof session !== 'object') return null;
  const s: Record<string, unknown> = { ...session };
  const field = SOURCE_ID_FIELDS[kind];
  const itemId = field && typeof s[field] === 'string' ? s[field] : '';
  if (
    s.audience !== 'staff' ||
    !itemId ||
    !owner.email ||
    (typeof s.teacherUid === 'string' && s.teacherUid.startsWith('pl:'))
  ) {
    return null;
  }
  const title =
    [s.title, s.quizTitle, s.activityTitle, s.appTitle, s.assignmentName]
      .find((t): t is string => typeof t === 'string' && t.trim() !== '')
      ?.trim()
      .slice(0, 200) ?? 'Untitled activity';
  const part: PlPart = {
    id: FOLD_PART_ID,
    kind,
    itemId,
    requirement: { kind: foldRequirement(kind, s), minPercent: 0 },
  };
  return {
    moduleId: foldModuleId(kind, sessionId),
    module: {
      ownerEmail: owner.email.toLowerCase(),
      ownerName: owner.name,
      title,
      objective: '',
      hours: 0,
      category: '',
      topics: [],
      format: 'online',
      parts: [
        {
          id: part.id,
          kind,
          itemId,
          title,
          requirement:
            part.requirement.kind === 'submit'
              ? { kind: 'submit' }
              : { kind: 'view' },
        },
      ],
      status: 'published',
      catalog: false,
      staffLink: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    entry: {
      kind,
      itemId,
      sessionId,
      variant: sessionVariant(part),
      ...(typeof s.code === 'string' ? { code: s.code } : {}),
      at: now,
    },
  };
}
