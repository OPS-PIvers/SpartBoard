import { useMemo } from 'react';
import { usePlcs } from '@/hooks/usePlcs';
import { usePlcGoals } from '@/hooks/usePlcGoals';

export const GROUP_FILTER_PREFIX = 'group:';

export const groupIdFromFilter = (filter: string): string | null =>
  filter.startsWith(GROUP_FILTER_PREFIX)
    ? filter.slice(GROUP_FILTER_PREFIX.length)
    : null;

export function useRoutineGuideGroups(filter: string) {
  const { plcs, loading } = usePlcs();
  const groupId = groupIdFromFilter(filter);
  const member = !!groupId && plcs.some((p) => p.id === groupId);
  const { goals, loading: goalsLoading } = usePlcGoals(member ? groupId : null);

  const groups = useMemo(
    () =>
      plcs
        .map((p) => ({ id: p.id, name: p.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [plcs]
  );

  const routineIds = useMemo(() => {
    const ids = new Set<string>();
    for (const goal of goals) {
      for (const p of goal.practices) if (p.routineId) ids.add(p.routineId);
    }
    return ids;
  }, [goals]);

  return {
    groups,
    groupId,
    missing: !!groupId && !loading && !member,
    routineIds,
    loading: loading || goalsLoading,
  };
}
