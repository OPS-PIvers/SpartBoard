export interface SyncedPoints {
  from: number[];
  to: number;
  added?: boolean;
}

export type SyncedPointsById = Record<string, SyncedPoints>;

const isPoints = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

export const questionPoints = (points: unknown): number =>
  isPoints(points) ? points : 1;

export const servedPoints = (points: unknown): number =>
  isPoints(points) && points > 0 ? points : 1;

export const replacedPoints = ({ from, to }: SyncedPoints): number[] =>
  from.filter((p) => p > 0 && p !== to);

export function readSyncedPoints(raw: unknown): SyncedPointsById {
  const out: SyncedPointsById = {};
  if (typeof raw !== 'object' || raw === null) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue;
    const { from, to, added } = value as Record<string, unknown>;
    if (Array.isArray(from) && isPoints(to))
      out[id] = {
        from: from.filter(isPoints),
        to,
        ...(added === true ? { added } : {}),
      };
  }
  return out;
}

export function assignedQuestionsChanged(
  raw: unknown,
  shownIds: ReadonlySet<unknown>
): { added: boolean; removed: boolean } {
  const entries = Object.entries(readSyncedPoints(raw));
  return {
    added: entries.some(([id, p]) => p.added === true && shownIds.has(id)),
    removed: entries.some(([id, p]) => !p.added && !shownIds.has(id)),
  };
}

export function withSyncedPoints<Q>(
  questions: readonly Q[],
  raw: unknown
): Q[] {
  const synced = readSyncedPoints(raw);
  return questions.map((q) => {
    if (typeof q !== 'object' || q === null) return q;
    const { id, points } = q as { id?: unknown; points?: unknown };
    const entry =
      typeof id === 'string' && Object.hasOwn(synced, id)
        ? synced[id]
        : undefined;
    return entry && replacedPoints(entry).includes(questionPoints(points))
      ? { ...q, points: entry.to }
      : q;
  });
}
