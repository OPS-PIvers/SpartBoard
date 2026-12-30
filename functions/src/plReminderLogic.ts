import {
  currentCycle,
  isHeld,
  renewsAt,
  type PlAssignment,
  type PlProgress,
  type PlRepeat,
} from './plProgressLogic';
import { assignedPeople } from './plReportLogic';
import type { PlMember } from './plProgressLogic';
import { boundedName, MAX_STAFF_NAME } from './staffNameText';
import type { MailContent } from './mailDoc';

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

const roundFrom = (progress: PlProgress | null) =>
  progress?.state === 'completed' ? progress.completedAt : progress?.cycleFrom;

export function cycleDue(
  row: PlAssignmentRow,
  progress: PlProgress | null,
  now: number,
  repeats: readonly PlRepeat[] = row.a.repeat ? [row.a.repeat] : []
): { dueAt: number | null; openedAt: number } | null {
  const first = { dueAt: row.dueAt, openedAt: row.createdAt };
  const from = roundFrom(progress);
  if (!from) return first;
  const reopens = row.a.repeat ? renewsAt(row.a.repeat, from) : null;
  if (reopens !== null && reopens <= now) {
    const openedAt = Math.max(reopens, row.createdAt);
    return {
      dueAt:
        row.dueAt === null
          ? null
          : openedAt + Math.max(0, row.dueAt - row.createdAt),
      openedAt,
    };
  }
  const reopened = repeats
    .map((r) => renewsAt(r, from))
    .filter((at) => at <= now);
  const started =
    progress?.state === 'in-progress'
      ? [Math.max(from, progress.openedAt ?? progress.startedAt)]
      : [];
  const opened = [...reopened, ...started];
  return opened.length > 0 && row.createdAt > Math.min(...opened)
    ? first
    : null;
}

function openItem(
  id: string,
  title: string,
  rows: readonly PlAssignmentRow[],
  progress: PlProgress | null,
  now: number
): PlOpenItem | null {
  const repeats = rows.flatMap((r) => (r.a.repeat ? [r.a.repeat] : []));
  const current = currentCycle(progress, repeats, now);
  if (current?.state === 'completed' || isHeld(current)) return null;
  let best: PlOpenItem | null = null;
  for (const row of rows) {
    const cycle = cycleDue(row, progress, now, repeats);
    if (!cycle) continue;
    if (
      !best ||
      (cycle.dueAt !== null &&
        (best.dueAt === null || cycle.dueAt < best.dueAt))
    ) {
      best = { id, title, ...cycle, assignmentId: row.id };
    }
  }
  return (
    best ?? {
      id,
      title,
      dueAt: null,
      openedAt: rows[0].createdAt,
      assignmentId: rows[0].id,
    }
  );
}

export type PlMail = MailContent;

export function openWork(input: {
  assignments: readonly PlAssignmentRow[];
  titles: ReadonlyMap<string, string>;
  staff: { members: readonly PlMember[]; left?: ReadonlySet<string> };
  progress: ReadonlyMap<string, ReadonlyMap<string, PlProgress>>;
  now: number;
}): Map<string, PlOpenItem[]> {
  const { assignments, titles, staff, progress, now } = input;
  const byPerson = new Map<string, Map<string, PlAssignmentRow[]>>();
  for (const row of assignments) {
    const id = row.a.moduleId;
    if (!titles.has(id)) continue;
    for (const email of assignedPeople([row.a], staff)) {
      const items = byPerson.get(email) ?? new Map<string, PlAssignmentRow[]>();
      byPerson.set(email, items);
      items.set(id, [...(items.get(id) ?? []), row]);
    }
  }
  const out = new Map<string, PlOpenItem[]>();
  for (const [email, items] of byPerson) {
    const open = [...items].flatMap(([id, rows]) => {
      const learner = progress.get(id)?.get(email) ?? null;
      return openItem(id, titles.get(id) ?? '', rows, learner, now) ?? [];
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
