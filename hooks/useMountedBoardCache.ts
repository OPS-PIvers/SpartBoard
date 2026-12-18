import { useEffect, useRef, useMemo } from 'react';
import type { Dashboard } from '@/types';
import { MOUNTED_BOARD_CACHE_SIZE } from '@/config/mountedBoardCache';

const MAX_LRU_HISTORY = 50;

export const useMountedBoardCache = (
  activeId: string | null,
  dashboards: Dashboard[],
  pinnedIds: Set<string> = new Set()
): Dashboard[] => {
  const lruRef = useRef<string[]>([]);

  useEffect(() => {
    if (!activeId) return;
    const existing = lruRef.current.filter((id) => id !== activeId);
    lruRef.current = [...existing, activeId].slice(-MAX_LRU_HISTORY);
  }, [activeId]);

  return useMemo(() => {
    const knownIds = new Set(dashboards.map((d) => d.id));
    // Pure filter of stale ids; the ref is never mutated here.
    // eslint-disable-next-line react-hooks/refs -- LRU history ref only orders boards that are already known
    const pruned = lruRef.current.filter((id) => knownIds.has(id));

    let working = pruned;
    if (activeId && knownIds.has(activeId)) {
      working = [...working.filter((id) => id !== activeId), activeId];
    }

    const cap = Math.max(1, MOUNTED_BOARD_CACHE_SIZE);
    let pinnedCount = 0;
    for (const id of working) if (pinnedIds.has(id)) pinnedCount += 1;
    const capForLru = Math.max(1, cap - pinnedCount);

    const pinnedSlots: string[] = [];
    const lruSlots: string[] = [];
    for (const id of working) {
      if (pinnedIds.has(id)) pinnedSlots.push(id);
      else lruSlots.push(id);
    }
    const keptLru =
      lruSlots.length > capForLru ? lruSlots.slice(-capForLru) : lruSlots;

    const orderedKeptIds = new Set([...pinnedSlots, ...keptLru]);
    const ordered = working.filter((id) => orderedKeptIds.has(id));
    return ordered
      .map((id) => dashboards.find((d) => d.id === id))
      .filter((d): d is Dashboard => Boolean(d));
  }, [activeId, dashboards, pinnedIds]);
};
