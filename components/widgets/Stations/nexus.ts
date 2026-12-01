import { RandomGroup, SharedGroup, Station } from '@/types';
import { WIDGET_PALETTE } from '@/config/colors';
import { resolveRandomGroupName } from '@/components/widgets/random/groupNames';

/** Only trust a Random-group name→roster-id resolution when BOTH the source (Random) and target (Stations) widgets are in class-roster mode — else a freeform-typed Random name could collide with an unrelated real student's name. */
export const shouldResolveRosterNames = (
  sourceRosterMode: 'class' | 'custom' | undefined,
  targetRosterMode: 'class' | 'custom' | undefined
): boolean => sourceRosterMode !== 'custom' && targetRosterMode !== 'custom';

/**
 * Convert Randomizer groups into a Stations widget config payload. Used by
 * the "Send Groups → Stations" button on the Randomizer settings panel; lives
 * in its own file so re-exporting it from Settings.tsx doesn't trip the
 * `react-refresh/only-export-components` lint rule.
 *
 * @param groups          The RandomGroup[] from config.lastResult.
 * @param sharedGroups    Optional dashboard.sharedGroups — used to resolve a
 *                        group's UUID id to its human-readable name.  Without
 *                        this, groups created by the random groupmaker (whose
 *                        `id` is a crypto.randomUUID()) would produce station
 *                        titles that are raw UUID strings instead of "Group 1",
 *                        "Group 2", etc.
 * @param rosterNameToId  Optional display-name -> roster student id map for
 *                        the TARGET Stations widget's active class roster.
 *                        When a group member's name resolves, the assignment
 *                        is keyed by the roster id instead of the raw name —
 *                        matching the id-keyed scheme the Stations widget
 *                        itself writes via `coalesceLegacyKeys`. Without this,
 *                        assignments are keyed by raw student display name,
 *                        which reaches Firestore unscrubbed (PII_WIDGET_FIELDS
 *                        has no way to strip a value-keyed map). Names that
 *                        don't resolve (custom-roster mode, or no map passed)
 *                        fall back to the legacy name-keyed entry.
 */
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
      // Prefer the roster student id (PII-safe, and disambiguates duplicate
      // display names). Last write wins for names that still collide —
      // either two roster students who resolve to the same key somehow, or
      // two identical custom-list names with no roster to disambiguate them.
      const key = rosterNameToId?.get(name) ?? name;
      assignments[key] = station.id;
    }
  });
  return { stations, assignments };
};

/** Station names in order, as the Randomizer gets them; an untitled station gets its numbered fallback. */
export const stationNamesForRandom = (
  stations: readonly Station[] | undefined,
  fallback: (number: number) => string
): string[] =>
  [...(stations ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((s) => s.title.trim() || fallback(s.order + 1));
