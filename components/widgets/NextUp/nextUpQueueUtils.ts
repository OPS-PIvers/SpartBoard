import type { NextUpQueueItem } from '@/types';

export function advanceNextUpQueue(
  queue: NextUpQueueItem[]
): NextUpQueueItem[] {
  const activeIdx = queue.findIndex((q) => q.status === 'active');
  const nextIdx = queue.findIndex((q) => q.status === 'waiting');

  return queue.map((item, idx) => {
    if (idx === activeIdx) return { ...item, status: 'done' as const };
    if (idx === nextIdx) return { ...item, status: 'active' as const };
    return item;
  });
}

export function shouldExpireNextUpQueue(
  isActive: boolean | undefined,
  createdAt: number | undefined,
  now: Date
): boolean {
  if (!isActive || createdAt == null) return false;
  const createdDate = new Date(createdAt).toDateString();
  const today = now.toDateString();
  return createdDate !== today;
}

export const NEXT_UP_QUEUE_CAP = 500;

export type NextUpQueueAction =
  | { type: 'joined'; entries: Omit<NextUpQueueItem, 'status'>[] }
  | { type: 'advance' }
  | { type: 'reset' }
  | { type: 'replace'; queue: NextUpQueueItem[] };

export function nextUpQueueReducer(
  queue: NextUpQueueItem[],
  action: NextUpQueueAction
): NextUpQueueItem[] {
  switch (action.type) {
    case 'joined': {
      const next = [...queue];
      for (const entry of action.entries) {
        if (next.length >= NEXT_UP_QUEUE_CAP) break;
        if (next.some((item) => item.id === entry.id)) continue;
        next.push({
          ...entry,
          status: next.length === 0 ? 'active' : 'waiting',
        });
      }
      return next.length === queue.length ? queue : next;
    }
    case 'advance':
      return advanceNextUpQueue(queue);
    case 'reset':
      return [];
    case 'replace':
      return action.queue;
  }
}
