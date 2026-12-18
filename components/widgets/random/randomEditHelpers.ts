import { RandomGroup } from '@/types';
import { shuffleArray } from '@/utils/randomHelpers';

export const UNASSIGNED_ZONE_ID = '__unassigned__';

type Member = { name: string; id?: string };

function membersOf(group: RandomGroup): Member[] {
  const ids =
    group.studentIds?.length === group.names.length
      ? group.studentIds
      : undefined;
  return group.names.map((name, i) => ({ name, id: ids?.[i] }));
}

function withMembers(group: RandomGroup, members: Member[]): RandomGroup {
  const next: RandomGroup = { ...group, names: members.map((m) => m.name) };
  delete next.studentIds;
  if (members.length > 0 && members.every((m) => m.id !== undefined)) {
    next.studentIds = members.map((m) => m.id as string);
  }
  return next;
}

function appendToGroup(group: RandomGroup, member: Member): RandomGroup {
  if (group.names.includes(member.name)) return group;
  return withMembers(group, [...membersOf(group), member]);
}

function removeFromGroup(group: RandomGroup, name: string): RandomGroup {
  if (!group.names.includes(name)) return group;
  return withMembers(
    group,
    membersOf(group).filter((m) => m.name !== name)
  );
}

export function findGroupIdForName(
  groups: RandomGroup[] | null | undefined,
  name: string
): string | null {
  if (!groups) return null;
  for (const g of groups) {
    if (g.names.includes(name)) return g.id ?? null;
  }
  return null;
}

export function moveNameToGroup(
  groups: RandomGroup[],
  name: string,
  targetGroupId: string
): RandomGroup[] {
  const member = groups.flatMap(membersOf).find((m) => m.name === name) ?? {
    name,
  };
  const cleaned = groups.map((g) => removeFromGroup(g, name));
  if (targetGroupId === UNASSIGNED_ZONE_ID) return cleaned;
  return cleaned.map((g) =>
    g.id === targetGroupId ? appendToGroup(g, member) : g
  );
}

export function toggleLockedName(
  lockedNames: string[] | undefined,
  name: string
): string[] {
  const current = lockedNames ?? [];
  return current.includes(name)
    ? current.filter((n) => n !== name)
    : [...current, name];
}

export function clearLockedNames(
  lockedNames: string[] | undefined,
  names: string[]
): string[] {
  if (!lockedNames || lockedNames.length === 0) return [];
  const drop = new Set(names);
  return lockedNames.filter((n) => !drop.has(n));
}

export interface RebalanceArgs {
  currentGroups: RandomGroup[];
  lockedNames: string[];
  freshGroups: RandomGroup[];
}

export function mergeLockedWithFresh({
  currentGroups,
  lockedNames,
  freshGroups,
}: RebalanceArgs): RandomGroup[] {
  const lockedSet = new Set(lockedNames);
  return currentGroups.map((g, i) => {
    const kept = membersOf(g).filter((m) => lockedSet.has(m.name));
    const fresh = freshGroups[i] ? membersOf(freshGroups[i]) : [];
    const deduped = fresh.filter((m) => !kept.some((k) => k.name === m.name));
    return withMembers(g, [...kept, ...deduped]);
  });
}

export function shuffleWithLocks(
  current: string[],
  lockedNames: string[]
): string[] {
  const lockedSet = new Set(lockedNames);
  const lockedSlots = new Map<number, string>();
  const unlocked: string[] = [];
  current.forEach((name, i) => {
    if (lockedSet.has(name)) {
      lockedSlots.set(i, name);
    } else {
      unlocked.push(name);
    }
  });
  const shuffled = shuffleArray(unlocked);
  const result: string[] = [];
  let unlockedIdx = 0;
  for (let i = 0; i < current.length; i++) {
    if (lockedSlots.has(i)) {
      result.push(lockedSlots.get(i) as string);
    } else {
      result.push(shuffled[unlockedIdx++]);
    }
  }
  return result;
}

export function collectGroupNames(groups: RandomGroup[]): string[] {
  const out: string[] = [];
  for (const g of groups) out.push(...g.names);
  return out;
}

export function rotateGroups(
  groups: RandomGroup[],
  lockedNames: string[]
): RandomGroup[] {
  const lockedSet = new Set(lockedNames);
  const n = groups.length;
  return groups.map((g, i) => {
    const kept = membersOf(g).filter((m) => lockedSet.has(m.name));
    const incoming = membersOf(groups[(i - 1 + n) % n]).filter(
      (m) => !lockedSet.has(m.name)
    );
    return withMembers(g, [...kept, ...incoming]);
  });
}
