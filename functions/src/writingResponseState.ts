import { studentCloseAt, studentDueAt } from './studentWindow';

export type WritingResponseStatus =
  'draft' | 'turned-in' | 'returned' | 'revising';

export type WritingTurnedInBy = 'student' | 'timer' | 'teacher';

export const WRITING_RESPONSE_STATUSES: readonly WritingResponseStatus[] = [
  'draft',
  'turned-in',
  'returned',
  'revising',
];

export const WRITING_LOG_CHUNK_BYTES = 200_000;
export const WRITING_LOG_MAX_CHUNKS = 10;
export const WRITING_CLOSE_GRACE_MS = 120_000;
export const WRITING_TIMER_SKEW_MS = 5_000;
export const WRITING_TIMED_FLUSH_GRACE_MS = 30_000;
export const WRITING_HTML_MAX_BYTES = 400_000;

export function isWritingUnlocked(status: WritingResponseStatus): boolean {
  return status === 'draft' || status === 'revising';
}

export function deriveWritingStatus(doc: unknown): WritingResponseStatus {
  if (typeof doc !== 'object' || doc === null) return 'draft';
  const raw = (doc as { status?: unknown }).status;
  if ((WRITING_RESPONSE_STATUSES as readonly unknown[]).includes(raw))
    return raw as WritingResponseStatus;
  return typeof (doc as { turnedInAt?: unknown }).turnedInAt === 'number'
    ? 'turned-in'
    : 'draft';
}

export function isWritingTurnedIn(status: WritingResponseStatus): boolean {
  return status === 'turned-in' || status === 'returned';
}

export interface WritingTakeBackFacts {
  now: number;
  dueAt: number | null;
  hasFeedback: boolean;
  timed: boolean;
  closeAt?: number | null;
}

export type WritingTakeBackBlock =
  'not-turned-in' | 'feedback' | 'past-due' | 'timed' | 'closed';

export function takeBackBlock(
  status: WritingResponseStatus,
  facts: WritingTakeBackFacts
): WritingTakeBackBlock | null {
  if (status !== 'turned-in') return 'not-turned-in';
  if (facts.timed) return 'timed';
  if (facts.hasFeedback) return 'feedback';
  if (facts.dueAt !== null && facts.now > facts.dueAt) return 'past-due';
  if (
    facts.closeAt != null &&
    facts.now > facts.closeAt + WRITING_CLOSE_GRACE_MS
  )
    return 'closed';
  return null;
}

export function canTakeBack(
  status: WritingResponseStatus,
  facts: WritingTakeBackFacts
): boolean {
  return takeBackBlock(status, facts) === null;
}

export interface WritingTurnInFacts {
  now: number;
  closeAt: number | null;
  wordCount: number;
  minWords?: number;
  maxWords?: number;
  enforceWordLimit?: boolean;
}

export type WritingTurnInBlock = 'locked' | 'closed' | 'too-short' | 'too-long';

export function turnInBlock(
  status: WritingResponseStatus,
  facts: WritingTurnInFacts
): WritingTurnInBlock | null {
  if (!isWritingUnlocked(status)) return 'locked';
  if (
    facts.closeAt !== null &&
    facts.now > facts.closeAt + WRITING_CLOSE_GRACE_MS
  )
    return 'closed';
  if (facts.enforceWordLimit) {
    if (facts.minWords !== undefined && facts.wordCount < facts.minWords)
      return 'too-short';
    if (facts.maxWords !== undefined && facts.wordCount > facts.maxWords)
      return 'too-long';
  }
  return null;
}

export function canTurnIn(
  status: WritingResponseStatus,
  facts: WritingTurnInFacts
): boolean {
  return turnInBlock(status, facts) === null;
}

export function canSaveFeedback(
  status: WritingResponseStatus,
  draftExists: boolean
): boolean {
  return draftExists && status !== 'draft';
}

export type WritingEvent =
  | { type: 'turn-in' }
  | { type: 'take-back'; facts: WritingTakeBackFacts; draftsLeft: number }
  | { type: 'return' }
  | { type: 'return-for-revision' };

export function writingTransition(
  status: WritingResponseStatus,
  event: WritingEvent
): WritingResponseStatus {
  switch (status) {
    case 'draft':
    case 'revising':
      if (event.type === 'turn-in') return 'turned-in';
      if (status === 'revising' && event.type === 'return-for-revision')
        return 'revising';
      return status;
    case 'turned-in':
      if (event.type === 'take-back')
        return canTakeBack(status, event.facts)
          ? event.draftsLeft > 0
            ? 'revising'
            : 'draft'
          : status;
      if (event.type === 'return') return 'returned';
      if (event.type === 'return-for-revision') return 'revising';
      return status;
    case 'returned':
      if (event.type === 'return') return 'returned';
      if (event.type === 'return-for-revision') return 'revising';
      return status;
  }
}

export function writingEventAllowed(
  status: WritingResponseStatus,
  event: WritingEvent
): boolean {
  if (writingTransition(status, event) !== status) return true;
  return (
    (status === 'returned' && event.type === 'return') ||
    (status === 'revising' && event.type === 'return-for-revision')
  );
}

export function resolveWritingCloseAt(
  session: {
    closeAt?: unknown;
    studentWindows?: unknown;
    status?: unknown;
    endedAt?: unknown;
  },
  pointerCloseAt?: unknown
): number | null {
  const close = studentCloseAt(session, pointerCloseAt);
  if (session.status !== 'ended') return close;
  const ended = typeof session.endedAt === 'number' ? session.endedAt : 0;
  return close === null ? ended : Math.min(close, ended);
}

export function resolveWritingDueAt(
  session: { dueAt?: unknown; dueAtByClassId?: unknown },
  classId: string | null,
  pointerDueAt?: unknown
): number | null {
  return studentDueAt(session, classId, pointerDueAt);
}

export function writingDeadline(
  startedAt: number,
  timeLimitMinutes: unknown,
  timeMultiplier?: unknown
): number | null {
  if (typeof timeLimitMinutes !== 'number' || timeLimitMinutes <= 0)
    return null;
  if (timeMultiplier === 'unlimited') return null;
  const factor =
    timeMultiplier === 1.5 || timeMultiplier === 2 ? timeMultiplier : 1;
  return startedAt + Math.round(timeLimitMinutes * factor * 60_000);
}

export function timedTurnInDue(now: number, deadlineAt: number): boolean {
  return now >= deadlineAt - WRITING_TIMER_SKEW_MS;
}

const BREAKING_TAG_START =
  /^<\/?(?:p|div|br|li|ul|ol|h[1-6]|blockquote|pre|tr|td|th|table|hr)\b/i;

function replaceBreakingTags(html: string): string {
  let out = '';
  let last = 0;
  let gt = -1;
  for (let i = html.indexOf('<'); i !== -1; i = html.indexOf('<', i + 1)) {
    if (gt < i) {
      gt = html.indexOf('>', i);
      if (gt === -1) break;
    }
    if (!BREAKING_TAG_START.test(html.slice(i, i + 13))) continue;
    out += html.slice(last, i) + ' ';
    last = gt + 1;
    i = gt;
  }
  return out + html.slice(last);
}

export function stripTagsOnce(html: string, allowEmpty = false): string {
  let out = '';
  let last = 0;
  let i = html.indexOf('<');
  while (i !== -1) {
    const gt = html.indexOf('>', allowEmpty ? i : i + 1);
    if (gt === -1) break;
    if (!allowEmpty && gt === i + 1) {
      i = html.indexOf('<', i + 1);
      continue;
    }
    out += html.slice(last, i);
    last = gt + 1;
    i = html.indexOf('<', last);
  }
  return out + html.slice(last);
}

export function countWritingWords(html: string): number {
  if (!html) return 0;
  let stripped = replaceBreakingTags(html);
  let previous;
  do {
    previous = stripped;
    stripped = stripTagsOnce(stripped);
  } while (stripped !== previous);
  const text = stripped
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.split(' ').length : 0;
}

export function writingGradingMax(grading: unknown): number | null {
  if (typeof grading !== 'object' || grading === null) return null;
  const g = grading as {
    mode?: unknown;
    points?: unknown;
    rubricSnapshot?: { criteria?: unknown; totalPoints?: unknown };
  };
  if (g.mode === 'points')
    return typeof g.points === 'number' && Number.isFinite(g.points)
      ? g.points
      : null;
  if (g.mode !== 'rubric') return null;
  const criteria = g.rubricSnapshot?.criteria;
  if (!Array.isArray(criteria)) return null;
  const typed = g.rubricSnapshot?.totalPoints;
  if (typeof typed === 'number' && Number.isInteger(typed) && typed >= 1)
    return typed;
  let total = 0;
  for (const c of criteria) {
    const levels = (c as { levels?: unknown } | null)?.levels;
    if (!Array.isArray(levels)) continue;
    let top = 0;
    for (const l of levels) {
      const p = (l as { points?: unknown } | null)?.points;
      if (typeof p === 'number' && Number.isFinite(p)) top = Math.max(top, p);
    }
    total += top;
  }
  return total > 0 ? total : null;
}
