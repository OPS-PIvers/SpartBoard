// Recording takes still `pending` after turn-in with no archive entry; light enough for the turn-in trigger.
import { toMillis } from './gradebook/gradeRowMath';

type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Ids of artifacts in a completed response still `pending` with no `artifactArchive` entry. */
export function pendingArtifactsWithoutArchive(
  data: Doc | undefined
): string[] {
  if (!data || data.status !== 'completed' || !Array.isArray(data.answers))
    return [];
  const archive = isDoc(data.artifactArchive) ? data.artifactArchive : {};
  const ids: string[] = [];
  for (const answer of data.answers as unknown[]) {
    const artifacts = isDoc(answer) ? answer.artifacts : undefined;
    if (!Array.isArray(artifacts)) continue;
    for (const a of artifacts as unknown[]) {
      if (!isDoc(a) || a.uploadState !== 'pending') continue;
      if (typeof a.id === 'string' && a.id && !(a.id in archive))
        ids.push(a.id);
    }
  }
  return ids;
}

/** The server's turn-in time, else the claimed one; null when neither is a time. */
export function turnedInAtMs(data: Doc): number | null {
  const stamp = isDoc(data.turnIn) ? toMillis(data.turnIn.at) : null;
  return stamp ?? toMillis(data.submittedAt);
}
