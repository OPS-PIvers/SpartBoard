interface HeldCopyEntry {
  serverCopy?: { updatedAt?: number };
  lastWriteAt?: number;
  lastWriteSeenCount?: number;
}

export const heldCopyIsCurrent = (
  entry: HeldCopyEntry,
  seenUpdatedAts: readonly number[] | undefined,
  seenCount = 0
): boolean =>
  entry.serverCopy !== undefined &&
  (entry.lastWriteAt === undefined ||
    (seenUpdatedAts?.includes(entry.lastWriteAt) ?? false) ||
    (entry.lastWriteSeenCount !== undefined &&
      seenCount > entry.lastWriteSeenCount &&
      (entry.serverCopy.updatedAt ?? 0) >= entry.lastWriteAt));
