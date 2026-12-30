import type { Building } from '@/config/buildings';

const ELEMENTARY: ReadonlySet<string> = new Set(['k-2', '3-5']);

const bandOf = (b: Building): 'elementary' | 'secondary' | 'mixed' => {
  const young = b.gradeLevels.some((g) => ELEMENTARY.has(g));
  const old = b.gradeLevels.some((g) => !ELEMENTARY.has(g));
  if (young && old) return 'mixed';
  return young ? 'elementary' : 'secondary';
};

export function peerBuildings(
  id: string,
  buildings: readonly Building[]
): string[] {
  const own = buildings.find((b) => b.id === id);
  if (!own || own.gradeLevels.length === 0) return [];
  const band = bandOf(own);
  if (band === 'mixed') return [];
  return buildings
    .filter(
      (b) => b.id !== id && b.gradeLevels.length > 0 && bandOf(b) === band
    )
    .map((b) => b.id);
}
