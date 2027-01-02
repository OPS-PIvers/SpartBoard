export interface SyncedPoints {
  version: number;
  at: number;
  points: Record<string, number>;
  moved?: string[];
}

const isNumber = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

const fields = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};

export const questionPoints = (points: unknown): number =>
  isNumber(points) ? points : 1;

export function syncedPointsOf(assignment: unknown): SyncedPoints | undefined {
  const { syncedPoints, sync } = fields(assignment);
  const { version, at, points } = fields(syncedPoints);
  const { syncedVersion } = fields(sync);
  if (!isNumber(version) || !isNumber(at)) return undefined;
  if (isNumber(syncedVersion) && syncedVersion > version) return undefined;
  return { version, at, points: fields(points) as Record<string, number> };
}

export function withSyncedPoints<Q>(
  questions: readonly Q[],
  savedAt: unknown,
  synced: SyncedPoints | undefined
): readonly Q[] {
  if (!synced || (isNumber(savedAt) && savedAt > synced.at)) return questions;
  return questions.map((q) => {
    const { id, points } = fields(q);
    const now =
      typeof id === 'string' && Object.hasOwn(synced.points, id)
        ? synced.points[id]
        : undefined;
    return isNumber(now) && now !== questionPoints(points)
      ? { ...q, points: now }
      : q;
  });
}
