import type { AssignedClass, AssignedStatus } from '@/utils/assignedStatus';
import { formatOpensAt } from './assignedWording';

// ASSIGNED_LIST_AND_PAGE.md V1 to V3 and W2: the dated list's words and its one due-now button.

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** V1: the only status words a teacher sees. */
export type PageStatusWord = 'Open' | 'Paused' | 'Closed';

export interface RowSentence {
  /** Null when no class has opened yet (V2). */
  word: PageStatusWord | null;
  /** The status word's own words, such as "Open for Period 2". */
  lead: string;
  /** What happens next or what is left, joined with " · ". */
  detail: string[];
  /** Classes paused while others are open, as in "2 paused"; null otherwise. */
  alsoPaused?: string | null;
}

const submittedText = (classes: readonly AssignedClass[]) => {
  const n = classes.reduce((t, c) => t + c.submitted, 0);
  const totals = classes.map((c) => c.total);
  const total = totals.every((t) => t != null)
    ? totals.reduce<number>((t, x) => t + (x ?? 0), 0)
    : null;
  return total != null && total > 0
    ? `${n} of ${total} submitted`
    : `${n} submitted`;
};

// A one-class run still names its class when it has one, as in "Open for Period 1".
const forClasses = (word: string, of: readonly AssignedClass[]) =>
  of.length === 0
    ? word
    : of.length === 1
      ? of[0].label
        ? `${word} for ${of[0].label}`
        : word
      : `${word} for ${of.length} classes`;

/** V2: what happens next for classes not opened yet, as sentence parts; empty when nothing is set. */
export function nextParts(
  waiting: readonly AssignedClass[],
  nowMs: number
): string[] {
  if (waiting.length === 0) return [];
  const inClass = waiting.find((c) => c.inSession && c.status === 'ready');
  if (inClass)
    return [
      !inClass.label ? 'In class now' : `${inClass.label} is in class now`,
    ];
  const timed = waiting
    .filter((c) => c.status === 'scheduled' && c.opensAt != null)
    .sort((a, b) => (a.opensAt as number) - (b.opensAt as number));
  if (timed.length === 0) return [];
  const first = timed[0];
  const at = formatOpensAt(first.opensAt as number, nowMs);
  const same = waiting.every(
    (c) => c.status === 'scheduled' && c.opensAt === first.opensAt
  );
  if (same || !first.label) return [`Opens ${at}`];
  const rest = waiting.length - 1;
  return [
    `${first.label} opens ${at}`,
    `${plural(rest, 'more class', 'more classes')}`,
  ];
}

/** "Periods 3, 4 and 5" for classes named "Period N"; otherwise the names in a list. */
export function classNames(labels: readonly string[]): string {
  const named = labels.filter((l) => l.trim());
  const nums = named.map((l) => /^Period (\S+)$/.exec(l.trim())?.[1]);
  const list = (xs: readonly string[]) =>
    xs.length <= 1
      ? (xs[0] ?? '')
      : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
  if (named.length > 1 && nums.every((n): n is string => !!n))
    return `Periods ${list(nums)}`;
  return list(named);
}

/** V3: what is left once a run is closed; empty when nothing is. */
function leftText(s: AssignedStatus): string | null {
  switch (s.grading) {
    case 'needs-grading': {
      const n = s.line.kind === 'needs-grading' ? s.line.count : 0;
      return n > 0
        ? `${plural(n, 'answer', 'answers')} to grade`
        : 'Answers to grade';
    }
    case 'scores-unpublished':
      return 'scores not published';
    case 'scores-published':
      return 'scores published';
    default:
      return null;
  }
}

/** W1: the row's one sentence, as a status word plus what happens next or what is left. */
export function rowSentence(s: AssignedStatus, nowMs: number): RowSentence {
  const by = (st: AssignedClass['status']) =>
    s.classes.filter((c) => c.status === st);
  const open = by('open');
  const paused = by('paused');
  const waiting = s.classes.filter(
    (c) => c.status === 'ready' || c.status === 'scheduled'
  );
  const detail: string[] = [];
  if (s.line.kind === 'view-only') {
    return {
      word:
        open.length > 0 ? 'Open' : by('closed').length > 0 ? 'Closed' : null,
      lead: open.length > 0 ? 'Open' : 'Closed',
      detail: ['View only'],
    };
  }
  if (open.length > 0 || paused.length > 0) {
    const live = open.length > 0 ? open : paused;
    const word: PageStatusWord = open.length > 0 ? 'Open' : 'Paused';
    if (s.countsKnown) detail.push(submittedText(live));
    detail.push(...nextParts(waiting, nowMs));
    if (s.grading === 'needs-grading') {
      const left = leftText(s);
      if (left) detail.push(left);
    }
    const alsoPaused =
      open.length > 0 && paused.length > 0 ? `${paused.length} paused` : null;
    return { word, lead: forClasses(word, live), detail, alsoPaused };
  }
  if (waiting.length > 0) {
    const next = nextParts(waiting, nowMs);
    const closed = by('closed');
    if (closed.length > 0) {
      const left = leftText(s);
      return {
        word: 'Closed',
        lead: forClasses('Closed', closed),
        detail: [...next, ...(left ? [left] : [])],
      };
    }
    return {
      word: null,
      lead: next[0] ?? classNames(s.classes.map((c) => c.label)),
      detail: next.slice(1),
    };
  }
  const left = leftText(s);
  if (left) detail.push(left);
  return { word: 'Closed', lead: 'Closed', detail };
}

/** W2: the row's button, shown only when something is due now. */
export interface DueNow {
  kind: 'open' | 'close';
  /** Null on a single-line assignment, which acts on the whole run. */
  classKey: string | null;
  label: string;
}

export function dueNow(s: AssignedStatus): DueNow | null {
  const name = (c: AssignedClass) => (s.singleLine ? null : c.key);
  const opening = s.classes.find((c) => c.inSession && c.status === 'ready');
  if (opening)
    return {
      kind: 'open',
      classKey: name(opening),
      label: opening.label ? `Open for ${opening.label}` : 'Open',
    };
  const closing = s.classes.find((c) => c.openPastBell);
  if (closing)
    return {
      kind: 'close',
      classKey: name(closing),
      label: closing.label ? `Close ${closing.label}` : 'Close',
    };
  return null;
}

/** The row's date: "Today", "Yesterday", or "Dec 1". */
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

/** L4: the Library's one plain link for an assigned item, in the Assigned tab's words. */
export function libraryLinkText(s: AssignedStatus, nowMs: number): string {
  const due = dueNow(s);
  if (due) return due.label;
  const sentence = rowSentence(s, nowMs);
  return sentence.lead;
}
