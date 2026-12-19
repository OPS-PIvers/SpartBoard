import type { RandomGroup, SharedGroup } from '@/types';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const GROUP_LOOKS = [
  { color: 'bg-blue-500', name: 'Blue Barracudas' },
  { color: 'bg-red-500', name: 'Red Raccoons' },
  { color: 'bg-green-500', name: 'Green Geckos' },
  { color: 'bg-orange-500', name: 'Orange Otters' },
  { color: 'bg-purple-500', name: 'Purple Penguins' },
  { color: 'bg-teal-600', name: 'Teal Turtles' },
  { color: 'bg-pink-500', name: 'Pink Pelicans' },
  { color: 'bg-yellow-500', name: 'Yellow Yaks' },
  { color: 'bg-sky-500', name: 'Sky Sharks' },
  { color: 'bg-lime-500', name: 'Lime Lizards' },
  { color: 'bg-indigo-500', name: 'Indigo Iguanas' },
  { color: 'bg-rose-500', name: 'Rose Robins' },
  { color: 'bg-cyan-500', name: 'Cyan Coyotes' },
  { color: 'bg-amber-500', name: 'Amber Antelopes' },
  { color: 'bg-emerald-500', name: 'Emerald Eagles' },
  { color: 'bg-fuchsia-500', name: 'Fuchsia Foxes' },
  { color: 'bg-slate-600', name: 'Slate Squirrels' },
  { color: 'bg-violet-500', name: 'Violet Vipers' },
] as const;

export const LIGHT_GROUP_COLORS: ReadonlySet<string> = new Set([
  'bg-yellow-500',
  'bg-lime-500',
  'bg-amber-500',
]);

export const defaultGroupLook = (
  index: number
): { color: string; name: string } => {
  const look = GROUP_LOOKS[index % GROUP_LOOKS.length];
  const round = Math.floor(index / GROUP_LOOKS.length);
  return {
    color: look.color,
    name: round > 0 ? `${look.name} ${round + 1}` : look.name,
  };
};

export const defaultRandomGroupName = (index: number, looks = false): string =>
  looks ? defaultGroupLook(index).name : `Group ${index + 1}`;

export const isPlainGroupName = (name: string | undefined, index: number) =>
  (name ?? '').trim() === `Group ${index + 1}`;

export const resolveRandomGroupName = (
  group: RandomGroup,
  index: number,
  sharedGroups?: SharedGroup[],
  looks = false
): string => {
  const fallback = defaultRandomGroupName(index, looks);
  const rawId = group.id;
  if (!rawId) return fallback;
  if (UUID_RE.test(rawId)) {
    const resolved = (sharedGroups ?? []).find((sg) => sg.id === rawId)?.name;
    if (looks && isPlainGroupName(resolved, index)) return fallback;
    return resolved && resolved.trim().length > 0 ? resolved.trim() : fallback;
  }
  const trimmed = rawId.trim();
  return trimmed.length > 0 ? trimmed : fallback;
};
