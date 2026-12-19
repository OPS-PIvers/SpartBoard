import type { DrawableObject } from '@/types';
import { stableStringify } from '@/utils/stableStringify';

export const mergeAnnotationObjects = (
  local: DrawableObject[],
  server: DrawableObject[],
  baseline: DrawableObject[]
): DrawableObject[] => {
  const baseById = new Map(baseline.map((o) => [o.id, stableStringify(o)]));
  const serverById = new Map(server.map((o) => [o.id, o]));
  const localIds = new Set(local.map((o) => o.id));

  const merged: DrawableObject[] = [];
  for (const o of local) {
    const base = baseById.get(o.id);
    if (base === undefined) {
      merged.push(o);
      continue;
    }
    const unchangedLocally = stableStringify(o) === base;
    const remote = serverById.get(o.id);
    if (!remote) {
      if (!unchangedLocally) merged.push(o);
      continue;
    }
    merged.push(unchangedLocally ? remote : o);
  }
  for (const o of server) {
    if (!baseById.has(o.id) && !localIds.has(o.id)) merged.push(o);
  }
  return merged;
};
