import {
  currentCycle,
  renewsAt,
  type PlAssignment,
  type PlProgress,
} from './plProgressLogic';
import { assignedPeople } from './plReportLogic';
import type { PlMember } from './plProgressLogic';
import { boundedName, MAX_STAFF_NAME } from './staffNameText';

export const DAY_MS = 86_400_000;
export const DUE_SOON_MS = 3 * DAY_MS;
const ZONE = 'America/Chicago';

export interface PlAssignmentRow {
  id: string;
  a: PlAssignment;
  dueAt: number | null;
  createdAt: number;
}

export interface PlOpenItem {
  id: string;
  title: string;
  dueAt: number | null;
  openedAt: number;
  assignmentId: string;
}

const roundDone = (
  row: PlAssignmentRow,
  progress: PlProgress | null
): boolean =>
  !row.a.repeat &&
  !!(progress?.state === 'completed'
    ? progress.completedAt
    : progress?.cycleFrom);

export function cycleDue(
  row: PlAssignmentRow,
  progress: PlProgress | null,
  now: number
): { dueAt: number | null; openedAt: number } {
  const first = { dueAt: row.dueAt, openedAt: row.createdAt };
  const from =
    progress?.state === 'completed'
      ? progress.completedAt
      : progress?.cycleFrom;
  if (!from) return first;
  if (!row.a.repeat) return { dueAt: null, openedAt: row.createdAt };
  const reopens = renewsAt(row.a.repeat, from);
  if (reopens > now) return first;
  const openedAt = Math.max(reopens, row.createdAt);
  return {
    dueAt:
      row.dueAt === null
        ? null
        : openedAt + Math.max(0, row.dueAt - row.createdAt),
    openedAt,
  };
}

export interface PlMail {
  subject: string;
  text: string;
  html: string;
}

export function openWork(input: {
  assignments: readonly PlAssignmentRow[];
  titles: ReadonlyMap<string, string>;
  staff: { members: readonly PlMember[]; left?: ReadonlySet<string> };
  progress: ReadonlyMap<string, ReadonlyMap<string, PlProgress>>;
  now: number;
}): Map<string, PlOpenItem[]> {
  const { assignments, titles, staff, progress, now } = input;
  const byPerson = new Map<string, Map<string, PlOpenItem>>();
  const repeats = new Map<string, PlAssignment['repeat'][]>();
  const owedKeys = new Set<string>();
  for (const row of assignments) {
    const id = row.a.moduleId;
    const title = titles.get(id);
    if (title === undefined) continue;
    for (const email of assignedPeople([row.a], staff)) {
      const items = byPerson.get(email) ?? new Map<string, PlOpenItem>();
      byPerson.set(email, items);
      const key = `${email}|${id}`;
      repeats.set(key, [...(repeats.get(key) ?? []), row.a.repeat]);
      const prev = items.get(id);
      const learner = progress.get(id)?.get(email) ?? null;
      const cycle = cycleDue(row, learner, now);
      const owed = !roundDone(row, learner);
      if (
        !prev ||
        (owed && !owedKeys.has(key)) ||
        (owed &&
          cycle.dueAt !== null &&
          (prev.dueAt === null || cycle.dueAt < prev.dueAt))
      ) {
        items.set(id, { id, title, ...cycle, assignmentId: row.id });
        if (owed) owedKeys.add(key);
      }
    }
  }
  const out = new Map<string, PlOpenItem[]>();
  for (const [email, items] of byPerson) {
    const open = [...items.values()].filter((item) => {
      const rules = (repeats.get(`${email}|${item.id}`) ?? []).flatMap((r) =>
        r ? [r] : []
      );
      const p = progress.get(item.id)?.get(email) ?? null;
      return currentCycle(p, rules, now)?.state !== 'completed';
    });
    if (open.length) {
      out.set(
        email,
        open.sort(
          (x, y) =>
            (x.dueAt ?? Infinity) - (y.dueAt ?? Infinity) ||
            x.title.localeCompare(y.title)
        )
      );
    }
  }
  return out;
}

export const dueSoon = (
  item: Pick<PlOpenItem, 'dueAt'>,
  createdAt: number,
  now: number
): boolean =>
  item.dueAt !== null &&
  item.dueAt > now &&
  item.dueAt - now <= DUE_SOON_MS &&
  createdAt <= item.dueAt - DUE_SOON_MS;

export const dateText = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-US', {
    timeZone: ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

export const dayKey = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: ZONE });

const escape = (v: string): string =>
  v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const learningUrl = (origin: string) => `${origin}/learning`;

function mail(subject: string, lines: string[], origin: string): PlMail {
  const url = learningUrl(origin);
  return {
    subject,
    text: [...lines, '', `Open Professional Learning: ${url}`].join('\n'),
    html: `${lines.map((l) => `<p>${escape(l)}</p>`).join('')}<p><a href="${escape(url)}">Open Professional Learning</a></p>`,
  };
}

const named = (title: string) => title || 'Untitled module';

export function assignedMail(
  title: string,
  dueAt: number | null,
  origin: string
): PlMail {
  return mail(
    `New required learning: ${named(title)}`,
    [
      `${named(title)} was assigned to you.`,
      ...(dueAt !== null ? [`It is due ${dateText(dueAt)}.`] : []),
    ],
    origin
  );
}

export function dueSoonMail(
  title: string,
  dueAt: number,
  origin: string
): PlMail {
  return mail(
    `${named(title)} is due ${dateText(dueAt)}`,
    [`${named(title)} is due ${dateText(dueAt)}.`, 'It isn’t finished yet.'],
    origin
  );
}

export function digestMail(
  items: readonly PlOpenItem[],
  now: number,
  origin: string
): PlMail {
  const line = (i: PlOpenItem) =>
    i.dueAt === null
      ? named(i.title)
      : `${named(i.title)}: ${i.dueAt < now ? 'overdue since' : 'due'} ${dateText(i.dueAt)}`;
  return mail(
    items.length === 1
      ? 'You have 1 required item to finish'
      : `You have ${items.length} required items to finish`,
    items.map(line),
    origin
  );
}

export function remindMail(
  title: string,
  dueAt: number | null,
  sender: string,
  origin: string
): PlMail {
  const from = boundedName(sender, MAX_STAFF_NAME);
  return mail(
    `Reminder: ${named(title)}`,
    [
      from
        ? `${from} sent a reminder to finish ${named(title)}.`
        : `This is a reminder to finish ${named(title)}.`,
      ...(dueAt !== null ? [`It is due ${dateText(dueAt)}.`] : []),
    ],
    origin
  );
}
