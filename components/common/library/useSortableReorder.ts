import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { DashboardActionsContext } from '@/context/dashboardCanvasStore';
import {
  REORDER_FAILED_MESSAGE,
  REORDER_FAILED_TOAST,
} from '@/utils/reorderFailedToast';
import type {
  UseSortableReorderOptions,
  UseSortableReorderResult,
} from './types';

function reorderByIds<TItem>(
  items: TItem[],
  getId: (item: TItem) => string,
  orderedIds: string[]
): TItem[] {
  const byId = new Map<string, TItem>();
  for (const item of items) byId.set(getId(item), item);

  const reordered: TItem[] = [];
  const seen = new Set<string>();
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item !== undefined) {
      reordered.push(item);
      seen.add(id);
    }
  }
  for (const item of items) {
    if (!seen.has(getId(item))) reordered.push(item);
  }
  return reordered;
}

function sameIdList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  for (const id of b) {
    if (!setA.has(id)) return false;
  }
  return true;
}

export function useSortableReorder<TItem>(
  options: UseSortableReorderOptions<TItem>
): UseSortableReorderResult<TItem> {
  const { items, getId, onCommit } = options;

  const [orderedItems, setOrderedItems] = useState<TItem[]>(items);
  const [isCommitting, setIsCommitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const addToast = useContext(DashboardActionsContext)?.addToast;

  const lastSeenItemsRef = useRef<TItem[]>(items);

  // eslint-disable-next-line react-hooks/refs -- previous-items ref compared during render to adopt upstream changes
  if (lastSeenItemsRef.current !== items) {
    // eslint-disable-next-line react-hooks/refs -- previous-items ref compared during render to adopt upstream changes
    const previousIds = lastSeenItemsRef.current.map(getId);
    const currentIds = items.map(getId);
    const currentOrderedIds = orderedItems.map(getId);

    // eslint-disable-next-line react-hooks/refs -- previous-items ref compared during render to adopt upstream changes
    lastSeenItemsRef.current = items;

    if (!sameIdSet(previousIds, currentIds)) {
      setOrderedItems(items);
    } else if (!isCommitting && !sameIdList(previousIds, currentIds)) {
      setOrderedItems(items);
    } else if (!sameIdList(currentOrderedIds, currentIds)) {
      setOrderedItems(reorderByIds(items, getId, currentOrderedIds));
    } else if (items.some((item, i) => item !== orderedItems[i])) {
      setOrderedItems(items);
    }
  }

  const latestItemsRef = useRef(items);
  useLayoutEffect(() => {
    latestItemsRef.current = items;
  });

  const handleReorder = useCallback(
    async (nextOrderedIds: string[]) => {
      const previous = orderedItems;
      const next = reorderByIds(items, getId, nextOrderedIds);

      setOrderedItems(next);
      setIsCommitting(true);
      setError(null);

      try {
        await Promise.resolve(onCommit(nextOrderedIds));
        setError(null);
      } catch (err) {
        setOrderedItems(
          reorderByIds(latestItemsRef.current, getId, previous.map(getId))
        );
        setError(err instanceof Error ? err : new Error(String(err)));
        addToast?.(
          REORDER_FAILED_MESSAGE,
          'error',
          undefined,
          REORDER_FAILED_TOAST
        );
      } finally {
        setIsCommitting(false);
      }
    },
    [orderedItems, items, getId, onCommit, addToast]
  );

  return {
    orderedItems,
    handleReorder,
    isCommitting,
    error,
  };
}
