const revisions = new Map<string, number>();

export function driveSnapshotRevision(fileId: string): number {
  return revisions.get(fileId) ?? 0;
}

export function markDriveSnapshotChanged(fileId: string): void {
  revisions.set(fileId, driveSnapshotRevision(fileId) + 1);
}
