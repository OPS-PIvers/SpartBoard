import { RandomGroup, SharedGroup, Station } from '@/types';
import { WIDGET_PALETTE } from '@/config/colors';
import { resolveRandomGroupName } from '@/components/widgets/random/groupNames';

export const shouldResolveRosterNames = (
  sourceRosterMode: 'class' | 'custom' | undefined,
  targetRosterMode: 'class' | 'custom' | undefined
): boolean => sourceRosterMode !== 'custom' && targetRosterMode !== 'custom';

export const buildStationsFromRandomGroups = (
  groups: RandomGroup[],
  sharedGroups?: SharedGroup[],
  rosterNameToId?: Map<string, string>,
  groupLooks = false
): { stations: Station[]; assignments: Record<string, string | null> } => {
  const stations: Station[] = groups.map((group, i) => ({
    id: crypto.randomUUID(),
    title: resolveRandomGroupName(group, i, sharedGroups, groupLooks),
    color: WIDGET_PALETTE[i % WIDGET_PALETTE.length],
    order: i,
  }));
  const assignments: Record<string, string | null> = {};
  groups.forEach((group, i) => {
    const station = stations[i];
    for (const name of group.names) {
      const key = rosterNameToId?.get(name) ?? name;
      assignments[key] = station.id;
    }
  });
  return { stations, assignments };
};

export const stationNamesForRandom = (
  stations: readonly Station[] | undefined,
  fallback: (number: number) => string
): string[] =>
  [...(stations ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((s) => s.title.trim() || fallback(s.order + 1));
