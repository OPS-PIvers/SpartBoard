import { stableStringify } from '@/utils/stableStringify';

type Config = Record<string, unknown>;

export function mergeConfigEdits(
  stored: Config | undefined,
  base: Config | undefined,
  edited: Config | undefined
): Config | undefined {
  if (!stored) return edited;
  const merged: Config = { ...stored };
  for (const key of new Set([
    ...Object.keys(base ?? {}),
    ...Object.keys(edited ?? {}),
  ])) {
    const next = edited?.[key];
    if (stableStringify(next) === stableStringify(base?.[key])) continue;
    if (next === undefined) delete merged[key];
    else merged[key] = next;
  }
  return merged;
}
