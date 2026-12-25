import type { PlcActionItem, PlcNote } from '@/types';

const RECENT_DONE_MS = 14 * 24 * 60 * 60 * 1000;
const RECENT_DONE_LIMIT = 5;

export interface DoneActionItem {
  note: PlcNote;
  item: PlcActionItem;
}

export function selectMyDoneItems(
  notes: readonly PlcNote[],
  uid: string | null,
  now: number
): DoneActionItem[] {
  if (!uid) return [];
  const done: DoneActionItem[] = [];
  for (const note of notes) {
    if (note.deletedAt != null) continue;
    for (const item of note.actionItems ?? []) {
      if (!item.done || item.assigneeUid !== uid) continue;
      if (item.doneAt == null || now - item.doneAt > RECENT_DONE_MS) continue;
      done.push({ note, item });
    }
  }
  done.sort((a, b) => (b.item.doneAt ?? 0) - (a.item.doneAt ?? 0));
  return done.slice(0, RECENT_DONE_LIMIT);
}
