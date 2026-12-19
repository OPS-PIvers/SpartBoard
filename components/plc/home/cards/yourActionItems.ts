import type { PlcActionItem, PlcNote } from '@/types';

export type DueBucket = 'overdue' | 'today' | 'soon' | 'later' | 'none';

const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function dueBucket(
  dueAt: number | null | undefined,
  now: number
): DueBucket {
  if (dueAt == null) return 'none';
  const dueDay = startOfDay(dueAt);
  const today = startOfDay(now);
  if (dueDay < today) return 'overdue';
  if (dueDay === today) return 'today';
  if (dueDay <= today + 7 * DAY_MS) return 'soon';
  return 'later';
}

export interface ActionItemView {
  note: PlcNote;
  item: PlcActionItem;
  bucket: DueBucket;
}

export function selectMyActionItems(
  notes: readonly PlcNote[],
  uid: string | null,
  now: number
): ActionItemView[] {
  if (!uid) return [];
  const mine: ActionItemView[] = [];
  for (const note of notes) {
    if (note.deletedAt != null) continue;
    for (const item of note.actionItems ?? []) {
      if (item.done || item.assigneeUid !== uid) continue;
      mine.push({ note, item, bucket: dueBucket(item.dueAt, now) });
    }
  }

  mine.sort((a, b) => {
    const aHas = a.item.dueAt != null;
    const bHas = b.item.dueAt != null;
    if (aHas && bHas) {
      if (a.item.dueAt !== b.item.dueAt) {
        return (a.item.dueAt as number) - (b.item.dueAt as number);
      }
    } else if (aHas !== bHas) {
      return aHas ? -1 : 1;
    }
    return a.item.createdAt - b.item.createdAt;
  });

  return mine;
}
