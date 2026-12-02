/**
 * Roster-group helpers shared by the class pickers
 * (docs/plans/shipped/ROSTER_GROUPS_INTEGRATION.md D8/D16).
 */
import type { ClassRoster, RosterGroup } from '@/types';

/** Groups offered in widget pickers; pull-out reminder groups can opt out. */
export function groupMakerGroups(
  roster: ClassRoster | undefined
): RosterGroup[] {
  return (roster?.groups ?? []).filter((g) => g.inGroupMaker !== false);
}

/** Members still on the roster; `null` when the group no longer exists. */
export function countRosterGroupMembers(
  roster: ClassRoster | undefined,
  groupId: string
): number | null {
  const group = roster?.groups?.find((g) => g.id === groupId);
  if (!roster || !group) return null;
  const onRoster = new Set(roster.students.map((s) => s.id));
  return group.studentIds.filter((id) => onRoster.has(id)).length;
}

/**
 * Ids of a pool group's members, or `null` for "no pool — use the whole class".
 * `null` covers the gate being off, no group chosen, and a group deleted out
 * from under the widget (assumption 4: fall back to the whole class silently).
 */
export function rosterGroupMemberIds(
  roster: ClassRoster | undefined,
  groupId: string | null | undefined,
  enabled: boolean
): Set<string> | null {
  if (!enabled || !groupId || !roster) return null;
  const group = roster.groups?.find((g) => g.id === groupId);
  return group ? new Set(group.studentIds) : null;
}

/** True when any roster has a saved group, i.e. the submenu has something to show. */
export function anyRosterHasGroups(rosters: ClassRoster[]): boolean {
  return rosters.some((r) => groupMakerGroups(r).length > 0);
}

const sameGroup = (a: RosterGroup | undefined, b: RosterGroup | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Applies only the groups that differ between `base` and `edited` onto `latest`, so edits made elsewhere meanwhile survive. */
export function mergeGroupEdits(
  latest: RosterGroup[],
  base: RosterGroup[],
  edited: RosterGroup[]
): RosterGroup[] {
  const baseById = new Map(base.map((g) => [g.id, g]));
  const editedById = new Map(edited.map((g) => [g.id, g]));
  const ids = new Set([...baseById.keys(), ...editedById.keys()]);
  const changed = new Set(
    [...ids].filter((id) => !sameGroup(baseById.get(id), editedById.get(id)))
  );
  const kept = latest.flatMap((g) => {
    if (!changed.has(g.id)) return [g];
    const next = editedById.get(g.id);
    return next ? [next] : [];
  });
  const have = new Set(latest.map((g) => g.id));
  const added = edited.filter((g) => changed.has(g.id) && !have.has(g.id));
  return [...kept, ...added];
}
