import type { PlcActionItem } from '@/types';

export type ActionItemSort =
  'manual' | 'status' | 'due' | 'assignee' | 'created' | 'text';

export type ActionItemStatusFilter = 'all' | 'open' | 'done';

export type ActionItemDueFilter = 'all' | 'overdue' | 'today' | 'week' | 'none';

export type ActionItemAssigneeFilter = string;

export interface ActionItemView {
  sort: ActionItemSort;
  status: ActionItemStatusFilter;
  due: ActionItemDueFilter;
  assignee: ActionItemAssigneeFilter;
}

export const DEFAULT_ACTION_ITEM_VIEW: ActionItemView = {
  sort: 'manual',
  status: 'all',
  due: 'all',
  assignee: 'all',
};

export const ACTION_ITEM_SORTS: readonly ActionItemSort[] = [
  'manual',
  'status',
  'due',
  'assignee',
  'created',
  'text',
];

export const ACTION_ITEM_STATUS_FILTERS: readonly ActionItemStatusFilter[] = [
  'all',
  'open',
  'done',
];

export const ACTION_ITEM_DUE_FILTERS: readonly ActionItemDueFilter[] = [
  'all',
  'overdue',
  'today',
  'week',
  'none',
];

export function isDefaultActionItemView(view: ActionItemView): boolean {
  return (
    view.sort === DEFAULT_ACTION_ITEM_VIEW.sort &&
    view.status === DEFAULT_ACTION_ITEM_VIEW.status &&
    view.due === DEFAULT_ACTION_ITEM_VIEW.due &&
    view.assignee === DEFAULT_ACTION_ITEM_VIEW.assignee
  );
}

function dayStart(ms: number, days = 0): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + days);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function isActionItemOverdue(item: PlcActionItem, now: number): boolean {
  return !item.done && item.dueAt != null && item.dueAt < dayStart(now);
}

function matchesDue(
  item: PlcActionItem,
  due: ActionItemDueFilter,
  now: number
): boolean {
  if (due === 'all') return true;
  if (due === 'none') return item.dueAt == null;
  if (due === 'overdue') return isActionItemOverdue(item, now);
  if (item.dueAt == null) return false;
  const from = dayStart(now);
  const to = dayStart(now, due === 'today' ? 1 : 7);
  return item.dueAt >= from && item.dueAt < to;
}

export function filterActionItems(
  items: readonly PlcActionItem[],
  view: ActionItemView,
  now: number
): PlcActionItem[] {
  return items.filter((item) => {
    if (view.status === 'open' && item.done) return false;
    if (view.status === 'done' && !item.done) return false;
    if (view.assignee === 'unassigned' && item.assigneeUid != null)
      return false;
    if (
      view.assignee !== 'all' &&
      view.assignee !== 'unassigned' &&
      item.assigneeUid !== view.assignee
    ) {
      return false;
    }
    return matchesDue(item, view.due, now);
  });
}

function compareDue(a: PlcActionItem, b: PlcActionItem): number {
  const av = a.dueAt ?? null;
  const bv = b.dueAt ?? null;
  if (av == null && bv == null) return 0;
  if (av == null) return 1;
  if (bv == null) return -1;
  return av - bv;
}

function compareAssignee(
  a: PlcActionItem,
  b: PlcActionItem,
  nameFor: (uid: string) => string
): number {
  if (a.assigneeUid == null && b.assigneeUid == null) return 0;
  if (a.assigneeUid == null) return 1;
  if (b.assigneeUid == null) return -1;
  const an = nameFor(a.assigneeUid) || a.assigneeUid;
  const bn = nameFor(b.assigneeUid) || b.assigneeUid;
  return an.localeCompare(bn, undefined, { sensitivity: 'base' });
}

export function sortActionItems(
  items: readonly PlcActionItem[],
  sort: ActionItemSort,
  nameFor: (uid: string) => string
): PlcActionItem[] {
  if (sort === 'manual') return [...items];
  const decorated = items.map((item, index) => ({ item, index }));
  decorated.sort((a, b) => {
    let cmp = 0;
    if (sort === 'status') {
      cmp =
        Number(a.item.done) - Number(b.item.done) || compareDue(a.item, b.item);
    } else if (sort === 'due') {
      cmp = compareDue(a.item, b.item);
    } else if (sort === 'assignee') {
      cmp = compareAssignee(a.item, b.item, nameFor);
    } else if (sort === 'created') {
      cmp = b.item.createdAt - a.item.createdAt;
    } else if (sort === 'text') {
      cmp = a.item.text.localeCompare(b.item.text, undefined, {
        sensitivity: 'base',
      });
    }
    return cmp || a.index - b.index;
  });
  return decorated.map((d) => d.item);
}

export function visibleActionItems(
  items: readonly PlcActionItem[],
  view: ActionItemView,
  now: number,
  nameFor: (uid: string) => string
): PlcActionItem[] {
  return sortActionItems(
    filterActionItems(items, view, now),
    view.sort,
    nameFor
  );
}

export function applyVisibleReorder(
  all: readonly PlcActionItem[],
  nextVisible: readonly PlcActionItem[]
): PlcActionItem[] {
  const visibleIds = new Set(nextVisible.map((item) => item.id));
  const queue = [...nextVisible];
  return all.map((item) =>
    visibleIds.has(item.id) ? (queue.shift() ?? item) : item
  );
}
