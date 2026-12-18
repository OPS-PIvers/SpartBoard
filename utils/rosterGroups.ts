import type { ClassRoster, RosterGroup } from '@/types';

export function groupMakerGroups(
  roster: ClassRoster | undefined
): RosterGroup[] {
  return (roster?.groups ?? []).filter((g) => g.inGroupMaker !== false);
}

export function countRosterGroupMembers(
  roster: ClassRoster | undefined,
  groupId: string
): number | null {
  const group = roster?.groups?.find((g) => g.id === groupId);
  if (!roster || !group) return null;
  const onRoster = new Set(roster.students.map((s) => s.id));
  return group.studentIds.filter((id) => onRoster.has(id)).length;
}

export function rosterGroupMemberIds(
  roster: ClassRoster | undefined,
  groupId: string | null | undefined,
  enabled: boolean
): Set<string> | null {
  if (!enabled || !groupId || !roster) return null;
  const group = roster.groups?.find((g) => g.id === groupId);
  return group ? new Set(group.studentIds) : null;
}

export function anyRosterHasGroups(rosters: ClassRoster[]): boolean {
  return rosters.some((r) => groupMakerGroups(r).length > 0);
}

const sameGroup = (a: RosterGroup | undefined, b: RosterGroup | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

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
