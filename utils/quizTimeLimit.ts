import type { PauseSpan, StudentOverride } from '@/types';
import type { SupportRunState } from './supportStaff/contract';
import { applyTimeMultiplier } from './applyTimeMultiplier';

export const QUIZ_TIME_LIMIT_FEATURE = 'quiz-time-limit';
export const QUIZ_TIME_LIMIT_MIN_MINUTES = 1;
export const QUIZ_TIME_LIMIT_MAX_MINUTES = 240;
export const DEFAULT_QUIZ_TIME_LIMIT_MINUTES = 30;
/** Under this much time left the clock switches to its warning look. */
export const QUIZ_TIME_LIMIT_WARN_MS = 60_000;

/** Whole minutes in range, or null when the value is not a usable limit. */
export function clampQuizTimeLimitMinutes(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(
    QUIZ_TIME_LIMIT_MAX_MINUTES,
    Math.max(QUIZ_TIME_LIMIT_MIN_MINUTES, Math.round(n))
  );
}

export const MAX_PAUSE_SPANS = 100;

/** Pause time that fell inside the attempt, so the limit does not run through it. */
export function pausedMsSince(
  startedAtMs: number,
  spans: readonly PauseSpan[] | undefined
): number {
  let total = 0;
  for (const span of spans ?? []) {
    if (!(span.to > span.from)) continue;
    total += Math.max(0, span.to - Math.max(span.from, startedAtMs));
  }
  return total;
}

/** True when pausedAt starts a pause no Resume has closed yet. */
export function hasOpenPause(
  spans: readonly PauseSpan[] | undefined,
  pausedAt: number | undefined
): boolean {
  const lastTo = spans?.length ? spans[spans.length - 1].to : 0;
  return typeof pausedAt === 'number' && pausedAt > lastTo;
}

/** The span list with this Resume added; null when the session was not paused. */
export function appendPauseSpan(
  spans: readonly PauseSpan[] | undefined,
  pausedAt: number | undefined,
  now: number
): PauseSpan[] | null {
  if (typeof pausedAt !== 'number' || !(now > pausedAt)) return null;
  // A pause already closed by an earlier Resume (a reopened run keeps its old pausedAt).
  const lastTo = spans?.length ? spans[spans.length - 1].to : 0;
  if (pausedAt <= lastTo) return null;
  return [...(spans ?? []), { from: pausedAt, to: now }].slice(
    -MAX_PAUSE_SPANS
  );
}

/** Epoch ms when this attempt runs out; null when there is no limit for this student. */
export function resolveAttemptDeadline(
  startedAtMs: number | null | undefined,
  limitMinutes: number | null | undefined,
  multiplier: StudentOverride['timeMultiplier'],
  pauseSpans?: readonly PauseSpan[],
  /** Support staff's pause and added time for this student. */
  support?: SupportRunState | null
): number | null {
  const minutes = clampQuizTimeLimitMinutes(limitMinutes);
  if (minutes == null || typeof startedAtMs !== 'number') return null;
  // A held attempt has no deadline until it resumes.
  if (typeof support?.pausedAt === 'number') return null;
  const allowed = applyTimeMultiplier(minutes * 60_000, multiplier);
  const extra =
    typeof support?.extraMs === 'number' && support.extraMs > 0
      ? support.extraMs
      : 0;
  return Number.isFinite(allowed)
    ? startedAtMs + allowed + pausedMsSince(startedAtMs, pauseSpans) + extra
    : null;
}

/** True when an attempt's base time limit has run out, so an unlock should restart its clock. */
export function attemptClockRanOut(
  timeUp: boolean | undefined,
  startedAtMs: number | null,
  limitMinutes: number | null | undefined,
  now: number,
  pauseSpans?: readonly PauseSpan[]
): boolean {
  if (timeUp === true) return true;
  const minutes = clampQuizTimeLimitMinutes(limitMinutes);
  return (
    minutes != null &&
    startedAtMs != null &&
    now - startedAtMs - pausedMsSince(startedAtMs, pauseSpans) >=
      minutes * 60_000
  );
}

/** `m:ss`, or `h:mm:ss` from an hour up. */
export function formatTimeLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Reads a Firestore Timestamp-like value (or epoch ms) as epoch ms. */
export function timestampMillis(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (
    value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

interface PauseSource {
  status?: string;
  pauseSpans?: readonly PauseSpan[];
  pausedAt?: number;
  periodAccess?: Record<
    string,
    { state?: string; pausedAt?: number; pauseSpans?: readonly PauseSpan[] }
  >;
  studentAccess?: Record<string, number>;
  studentAccessFrom?: Record<string, number>;
  studentLetIn?: Record<string, { at?: unknown; until?: unknown }>;
}

/** This student's pass as a span: a Schedule pass from its start, a Let in from when it was given; null when unknown. Mirrors functions/src/quizTurnIn.ts. */
export function studentPassWindow(
  session: PauseSource,
  uid: unknown
): PauseSpan | null {
  if (typeof uid !== 'string') return null;
  const until = session.studentAccess?.[uid];
  if (typeof until !== 'number') return null;
  const from = session.studentAccessFrom?.[uid];
  const letIn = session.studentLetIn?.[uid];
  // A Let in record counts only for the pass it was written with, so an older tab's Let in falls back to holding.
  const start =
    typeof from === 'number'
      ? from
      : letIn && letIn.until === until && typeof letIn.at === 'number'
        ? letIn.at
        : null;
  return start !== null && until > start ? { from: start, to: until } : null;
}

/** Spans with the pass window cut out, since the student worked through it. */
function minusWindow(
  spans: readonly PauseSpan[],
  w: PauseSpan | null
): PauseSpan[] {
  if (!w) return [...spans];
  return spans.flatMap((s) =>
    [
      { from: s.from, to: Math.min(s.to, w.from) },
      { from: Math.max(s.from, w.to), to: s.to },
    ].filter((x) => x.to > x.from)
  );
}

/** Overlapping spans joined into one, oldest first. */
function unionSpans(spans: readonly PauseSpan[]): PauseSpan[] {
  const out: PauseSpan[] = [];
  for (const s of [...spans]
    .filter((x) => x.to > x.from)
    .sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ ...s });
  }
  return out;
}

/** The pauses one student's clock skips: the whole quiz's and their class's less their pass, and whether either holds it now (functions/src/quizTurnIn.ts withClassPauses). */
export function classPauses(
  session: PauseSource,
  classId: unknown,
  pass?: { uid: unknown; now: number }
): { pauseSpans: PauseSpan[]; pausedAt?: number; paused: boolean } {
  const row =
    typeof classId === 'string' ? session.periodAccess?.[classId] : undefined;
  const w = pass ? studentPassWindow(session, pass.uid) : null;
  let rowOpenAt =
    row && row.state !== 'open' && hasOpenPause(row.pauseSpans, row.pausedAt)
      ? row.pausedAt
      : undefined;
  const rowSpans = minusWindow(row?.pauseSpans ?? [], w);
  if (
    w &&
    pass &&
    w.from <= pass.now &&
    typeof rowOpenAt === 'number' &&
    w.to > rowOpenAt
  ) {
    // The class's pause stops at the pass's start and holds again once it ends.
    rowSpans.push({ from: rowOpenAt, to: w.from });
    rowOpenAt = w.to <= pass.now ? w.to : undefined;
  }
  const pauseSpans = unionSpans([...(session.pauseSpans ?? []), ...rowSpans]);
  const opens = [
    hasOpenPause(session.pauseSpans, session.pausedAt)
      ? session.pausedAt
      : undefined,
    rowOpenAt,
  ].filter((t): t is number => typeof t === 'number');
  const lastTo = pauseSpans.length ? pauseSpans[pauseSpans.length - 1].to : 0;
  const pausedAt =
    opens.length > 0 ? Math.max(Math.min(...opens), lastTo + 1) : undefined;
  const onPass = !!w && !!pass && pass.now >= w.from && pass.now < w.to;
  const rowHeld =
    !onPass &&
    !!row &&
    row.state !== 'open' &&
    typeof row.pausedAt === 'number';
  return {
    pauseSpans,
    ...(pausedAt != null ? { pausedAt } : {}),
    paused: session.status === 'paused' || rowHeld,
  };
}
