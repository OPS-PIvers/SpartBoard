export const ROOT_FOLDER_COUNT_KEY = 'root';

export interface HasFolderId {
  folderId?: string | null;
}

export function countItemsByFolder<T extends HasFolderId>(
  items: T[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = item.folderId ?? ROOT_FOLDER_COUNT_KEY;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}
