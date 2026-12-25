import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { formatOpensAt } from './assignedWording';

export interface HomeWords {
  noun: string;
  plural: string;
}

const QUIZ_WORDS: HomeWords = { noun: 'quiz', plural: 'quizzes' };

const WORDS: Record<string, HomeWords> = {
  quiz: QUIZ_WORDS,
  'video-activity': { noun: 'activity', plural: 'activities' },
  writing: { noun: 'assignment', plural: 'assignments' },
  'guided-learning': { noun: 'set', plural: 'sets' },
  miniApp: { noun: 'app', plural: 'mini-apps' },
  flashcards: { noun: 'set', plural: 'sets' },
};

export const homeWords = (widgetType: string): HomeWords =>
  WORDS[widgetType] ?? QUIZ_WORDS;

export interface HomeRow {
  id: string;
  status: AssignedStatus;
  assignment: {
    createdAt: number;
  };
}

export const isLive = (c: AssignedClass) =>
  c.status === 'open' || c.status === 'paused';

export const stillOpen = (c: AssignedClass): boolean =>
  isLive(c) && (c.openPastBell || c.leftOpenSince != null);

export const isViewOnly = (s: AssignedStatus): boolean =>
  s.line.kind === 'view-only';

export type NextStep = 'grade' | 'publish';

export function nextStep(s: AssignedStatus): NextStep | null {
  if (isViewOnly(s) || s.classes.some(isLive)) return null;
  if (s.grading === 'needs-grading') return 'grade';
  return s.grading === 'scores-unpublished' &&
    s.line.kind !== 'students-scheduled' &&
    s.classes.every((c) => c.status === 'closed')
    ? 'publish'
    : null;
}

export type LineTone = 'open' | 'attention' | 'plain';

const submittedText = (c: AssignedClass) =>
  c.total != null && c.total > 0
    ? `${c.submitted} of ${c.total} submitted`
    : `${c.submitted} submitted`;

export function classLine(
  c: AssignedClass,
  nowMs: number,
  counts: boolean
): { text: string; tone: LineTone } {
  const line = (word: string, tone: LineTone) => ({
    text: counts ? `${word} · ${submittedText(c)}` : word,
    tone,
  });
  switch (c.status) {
    case 'open':
      return stillOpen(c)
        ? line('Still open', 'attention')
        : line('Open', 'open');
    case 'paused':
      return line('Paused', 'attention');
    case 'closed':
      return line('Closed', 'plain');
    case 'scheduled':
      return {
        text:
          c.opensAt != null
            ? `Opens ${formatOpensAt(c.opensAt, nowMs)}`
            : 'Not opened',
        tone: 'plain',
      };
    case 'ready':
      return { text: 'Not opened', tone: 'plain' };
  }
}

export function notSubmitted(c: AssignedClass): number | null {
  return c.total != null && c.total > 0
    ? Math.max(c.total - c.submitted, 0)
    : null;
}

export const finishLine = (step: NextStep, count: number | null): string => {
  if (step === 'publish') return 'Scores not published';
  return count
    ? `${count} ${count === 1 ? 'student' : 'students'} to grade`
    : 'Needs grading';
};

function inClasses(word: string, of: readonly AssignedClass[]): string {
  const named = of.map((c) => c.label.trim()).filter(Boolean);
  if (named.length === 0) return word;
  if (named.length > 3) return `${word} in ${named.length} classes`;
  const numbers = named.map((l) => /^Period (\S+)$/.exec(l)?.[1]);
  const periods = named.length > 1 && numbers.every((n) => n != null);
  const parts = periods ? numbers : named;
  const list =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  return `${word} in ${periods ? 'Periods ' : ''}${list}`;
}

export interface HomeLine {
  text: string;
  tone: LineTone;
}

export function homeLine(s: AssignedStatus, nowMs: number): HomeLine {
  const plain = (text: string): HomeLine => ({ text, tone: 'plain' });
  const attention = (text: string): HomeLine => ({ text, tone: 'attention' });
  const by = (st: AssignedClass['status']) =>
    s.classes.filter((c) => c.status === st);

  if (isViewOnly(s))
    return plain(s.classes.some(isLive) ? 'Link shared' : 'Closed');
  if (s.onPaper) {
    const n = s.classes.reduce((t, c) => t + c.submitted, 0);
    return plain(
      s.countsKnown && n > 0 ? `On paper · ${n} submitted` : 'On paper'
    );
  }
  const live = s.classes.filter(isLive);
  const late = live.filter(stillOpen);
  if (late.length > 0) return attention(inClasses('Still open', late));
  const open = by('open');
  if (open.length > 0) return { text: inClasses('Open', open), tone: 'open' };
  if (live.length > 0) return attention(inClasses('Paused', live));

  const settled = s.movedToDone || s.legacyDone;
  const next = settled ? null : nextStep(s);
  if (next === 'grade')
    return attention(
      finishLine('grade', s.line.kind === 'needs-grading' ? s.line.count : null)
    );
  if (s.line.kind === 'students-scheduled') {
    const n = s.line.students.length;
    return plain(`${n} ${n === 1 ? 'student' : 'students'} scheduled`);
  }
  const timed = by('scheduled')
    .filter((c) => c.opensAt != null)
    .sort((a, b) => (a.opensAt ?? 0) - (b.opensAt ?? 0));
  if (timed.length > 0) {
    const first = timed[0];
    const at = formatOpensAt(first.opensAt ?? 0, nowMs);
    const same = s.classes.every((c) => c.opensAt === first.opensAt);
    return plain(
      same || !first.label ? `Opens ${at}` : `${first.label} opens ${at}`
    );
  }
  const waiting = s.classes.filter(
    (c) => c.status === 'ready' || c.status === 'scheduled'
  );
  if (waiting.length > 0)
    return plain(
      waiting.length === s.classes.length
        ? 'Not opened'
        : inClasses('Not opened', waiting)
    );
  if (next === 'publish') return attention(finishLine('publish', null));
  return plain(
    s.grading === 'scores-published' ? 'Scores published' : 'Closed'
  );
}

export function assignedDateLabel(ms: number, nowMs: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const diff = Math.round((day(nowMs) - day(ms)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(new Date(ms).getFullYear() !== new Date(nowMs).getFullYear()
      ? { year: 'numeric' }
      : {}),
  });
}
