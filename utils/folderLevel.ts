export function itemsAtFolderLevel<T>(
  items: readonly T[],
  levelId: string | null,
  folderOf: (item: T) => string | null
): T[] {
  return items.filter((item) => folderOf(item) === levelId);
}

export const liveFolderOf =
  <T>(
    field: (item: T) => string | null | undefined,
    isLive: (id: string) => boolean
  ) =>
  (item: T): string | null => {
    const id = field(item);
    return id != null && isLive(id) ? id : null;
  };
