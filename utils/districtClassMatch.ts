import {
  isSourcePrefixed,
  rawClassId,
} from '@/functions/src/shared/districtClassId';

export function sameClassId(
  a: string,
  b: string,
  orgId: string | null | undefined
): boolean {
  return a === b || rawClassId(a, orgId) === rawClassId(b, orgId);
}

export function rawClassIdSet(
  ids: Iterable<string>,
  orgId: string | null | undefined
): Set<string> {
  return new Set([...ids].map((id) => rawClassId(id, orgId)));
}

export function issuedClassId(id: string, issuedIds: Iterable<string>): string {
  return (
    [...issuedIds].find(
      (other) =>
        !isSourcePrefixed(other) &&
        other.includes(':') &&
        other.slice(other.indexOf(':') + 1) === id
    ) ?? id
  );
}

export function byRawClassId<T>(
  byClassId: Readonly<Record<string, T>> | null | undefined,
  orgId: string | null | undefined
): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(byClassId ?? {})) {
    const raw = rawClassId(key, orgId);
    if (raw === key || !(raw in out)) out[raw] = value;
  }
  return out;
}
