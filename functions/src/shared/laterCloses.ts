const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

export function classNeverOpened(
  row: {
    state?: unknown;
    openAt?: unknown;
    openedAt?: unknown;
    closedAt?: unknown;
  },
  accessMode: unknown,
  now: number
): boolean {
  const closedAt = num(row.closedAt);
  if (row.state === 'closed' && closedAt === null) return true;
  const openAt = num(row.openAt);
  if (openAt === null)
    return accessMode === 'assessment' && num(row.openedAt) === null;
  return (closedAt ?? now) < openAt;
}

export function outlastsScheduledClose(
  closeAt: number,
  scheduledCloses: readonly unknown[]
): boolean {
  const scheduled = scheduledCloses.map(num).find((c) => c !== null) ?? null;
  return scheduled === null || scheduled < closeAt;
}
