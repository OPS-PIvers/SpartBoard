export const BUILDING_ID_ALIASES: Readonly<Record<string, string>> = {
  'orono-high-school': 'high',
  'orono-middle-school': 'middle',
  'orono-intermediate-school': 'intermediate',
  'schumann-elementary': 'schumann',
};

export function canonicalBuildingIdServer(id: string): string {
  return Object.hasOwn(BUILDING_ID_ALIASES, id) ? BUILDING_ID_ALIASES[id] : id;
}

export function canonicalizeBuildingIdsServer(
  ids: readonly unknown[]
): string[] {
  const out: string[] = [];
  for (const raw of ids) {
    if (typeof raw !== 'string') continue;
    const canonical = canonicalBuildingIdServer(raw);
    if (!out.includes(canonical)) out.push(canonical);
  }
  return out;
}

export function buildingIdVariants(canonicalId: string): string[] {
  const out = [canonicalId];
  for (const [legacy, canonical] of Object.entries(BUILDING_ID_ALIASES)) {
    if (canonical === canonicalId && !out.includes(legacy)) out.push(legacy);
  }
  return out;
}
