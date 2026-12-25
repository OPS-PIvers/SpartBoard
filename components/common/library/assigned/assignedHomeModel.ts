import type {
  AssignedClass,
  AssignedStatus,
  GradingTrack,
} from '@/utils/assignedStatus';
import { formatOpensAt } from './assignedWording';

const DAY = 86_400_000;
export const RECENT_DAYS = 30;

export interface HomeWords {
  noun: string;
  plural: string;
  take: string;
  grades: boolean;
}

const QUIZ_WORDS: HomeWords = {
  noun: 'quiz',
  plural: 'quizzes',
  take: 'Take quiz',
  grades: true,
};

const WORDS: Record<string, HomeWords> = {
  quiz: QUIZ_WORDS,
  'video-activity': {
    noun: 'activity',
    plural: 'activities',
    take: 'Watch video',
    grades: true,
  },
  writing: {
    noun: 'assignment',
    plural: 'assignments',
    take: 'Write',
    grades: true,
  },
  'guided-learning': {
    noun: 'set',
    plural: 'sets',
    take: 'Do activity',
    grades: false,
  },
  miniApp: {
    noun: 'app',
    plural: 'mini-apps',
    take: 'Use app',
    grades: false,
  },
  flashcards: {
    noun: 'set',
    plural: 'sets',
    take: 'Study set',
    grades: false,
  },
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

const isLive = (c: AssignedClass) =>
  c.status === 'open' || c.status === 'paused';

export const stillOpen = (c: AssignedClass): boolean =>
  isLive(c) && (c.openPastBell || c.leftOpenSince != null);

export const isViewOnly = (s: AssignedStatus): boolean =>
  s.line.kind === 'view-only';

const RANK: Record<AssignedClass['status'], number> = {
  open: 0,
  paused: 1,
  ready: 2,
  scheduled: 2,
  closed: 3,
};

const rankOf = (s: AssignedStatus) =>
  Math.min(...s.classes.map((c) => RANK[c.status]));

export function activeRows<R extends HomeRow>(
  rows: readonly R[],
  nowMs: number
): R[] {
  return rows
    .filter(
      ({ status, assignment }) =>
        !isViewOnly(status) &&
        !status.movedToDone &&
        status.classes.some(
          (c) =>
            isLive(c) ||
            c.status === 'scheduled' ||
            (c.status === 'ready' &&
              assignment.createdAt > nowMs - RECENT_DAYS * DAY)
        )
    )
    .sort(
      (a, b) =>
        rankOf(a.status) - rankOf(b.status) ||
        b.assignment.createdAt - a.assignment.createdAt
    );
}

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

export const canDismiss = (s: AssignedStatus): boolean =>
  !s.movedToDone &&
  !s.legacyDone &&
  s.line.kind !== 'students-scheduled' &&
  nextStep(s) != null &&
  s.classes.every((c) => c.status === 'closed');

const endedAt = (r: HomeRow) =>
  Math.max(
    r.assignment.createdAt,
    ...r.status.classes.map((c) => c.closedAt ?? 0)
  );

export function toFinish<R extends HomeRow>(
  rows: readonly R[],
  nowMs: number
): R[] {
  const active = new Set(activeRows(rows, nowMs));
  return rows
    .filter(
      (r) =>
        !active.has(r) &&
        !r.status.movedToDone &&
        !r.status.legacyDone &&
        nextStep(r.status) != null &&
        endedAt(r) > nowMs - RECENT_DAYS * DAY
    )
    .sort((a, b) => endedAt(b) - endedAt(a));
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

export type StepId = 'take' | 'grade' | 'publish';

export interface HomeStep {
  id: StepId;
  label: string;
  state: 'done' | 'current' | 'later';
  line: string;
}

const gradeLine = (g: GradingTrack, count: number | null): string => {
  if (g === 'unknown') return '';
  if (g !== 'needs-grading') return 'Nothing to grade';
  return count
    ? `${count} ${count === 1 ? 'student' : 'students'} to grade`
    : 'Needs grading';
};

export const finishLine = (step: NextStep, count: number | null): string =>
  step === 'grade' ? gradeLine('needs-grading', count) : 'Scores not published';

export function homeSteps(
  s: AssignedStatus,
  o: { take: string; grades: boolean; publishes: boolean; count: number | null }
): HomeStep[] {
  const view = isViewOnly(s);
  const closed = s.classes.every((c) => c.status === 'closed');
  const list: (Omit<HomeStep, 'state'> & { done: boolean })[] = [
    { id: 'take', label: o.take, line: '', done: closed },
  ];
  if (o.grades && !view)
    list.push({
      id: 'grade',
      label: 'Grade',
      line: gradeLine(s.grading, o.count),
      done: s.grading !== 'needs-grading' && s.grading !== 'unknown',
    });
  if (o.publishes && !view)
    list.push({
      id: 'publish',
      label: 'Publish scores',
      line:
        s.grading === 'scores-published'
          ? 'Scores published'
          : 'Scores not published',
      done: s.grading === 'scores-published',
    });
  const current = list.findIndex((x) => !x.done);
  return list.map(({ done, ...x }, i) => ({
    ...x,
    state:
      i === current
        ? 'current'
        : done && (current < 0 || i < current)
          ? 'done'
          : 'later',
  }));
}
