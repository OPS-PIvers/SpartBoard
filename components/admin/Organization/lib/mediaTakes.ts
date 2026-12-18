import type { MediaResponseRow } from '@/hooks/useOrgMediaResponses';

export function isTakeDeletable(take: {
  archiveStatus: string;
  driveFileId?: string;
  hasStorageObject: boolean;
}): boolean {
  if (take.archiveStatus === 'deleted') return false;
  if (take.archiveStatus === 'deleting') return true;
  return Boolean(take.driveFileId) || take.hasStorageObject;
}

export function countDeletableTakes(row: MediaResponseRow): number {
  return row.takes.filter(isTakeDeletable).length;
}

export function countDeletableFiles(row: MediaResponseRow): number {
  return row.takes.reduce((sum, take) => {
    if (!isTakeDeletable(take)) return sum;
    const files = take.files?.filter(isTakeDeletable).length ?? 0;
    return sum + Math.max(files, 1);
  }, 0);
}
