import { issuedClassId } from '@/utils/districtClassMatch';

export function directoryIdByIssuedId(
  directoryIds: readonly string[],
  issuedIds: readonly string[]
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const id of directoryIds) out.set(issuedClassId(id, issuedIds), id);
  for (const id of directoryIds) out.set(id, id);
  return out;
}

export function withDirectoryClassIds<T extends { classIds: string[] }>(
  items: T[],
  directoryIds: ReadonlyMap<string, string>
): T[] {
  const changes = (id: string) => (directoryIds.get(id) ?? id) !== id;
  if (!items.some((item) => item.classIds.some(changes))) return items;
  return items.map((item) =>
    item.classIds.some(changes)
      ? {
          ...item,
          classIds: [
            ...new Set(item.classIds.map((id) => directoryIds.get(id) ?? id)),
          ],
        }
      : item
  );
}
