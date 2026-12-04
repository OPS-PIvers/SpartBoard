// Recording takes still `pending` after turn-in with no archive entry; light enough for the turn-in trigger.
import { toMillis } from './gradebook/gradeRowMath';

type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** The take that stands for each question: highest takeIndex, ties to the earliest answeredAt (as selectRepresentativeAnswers). */
function representativeAnswers(answers: unknown[]): Doc[] {
  const best = new Map<string, Doc>();
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  for (const a of answers) {
    if (!isDoc(a) || typeof a.questionId !== 'string') continue;
    const cur = best.get(a.questionId);
    const wins =
      !cur ||
      num(a.takeIndex) > num(cur.takeIndex) ||
      (num(a.takeIndex) === num(cur.takeIndex) &&
        num(a.answeredAt) < num(cur.answeredAt));
    if (wins) best.set(a.questionId, a);
  }
  return [...best.values()];
}

/** An id shaped like the ones clients mint (UUIDs), safe to use as a Firestore map key. */
export const isMintedArtifactId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[A-Za-z0-9_-]{1,128}$/.test(id) &&
  !/^__.*__$/.test(id);

/** Any stored artifact id (UUID, `hw_`/`pg_` ids) that Firestore accepts as a bounded `artifactArchive` key. */
export const isSafeArtifactMapKey = (id: unknown): id is string =>
  typeof id === 'string' &&
  id.length > 0 &&
  Buffer.byteLength(id, 'utf8') <= 512 &&
  !/^__.*__$/.test(id) &&
  !id.includes('/');

/** Ids of artifacts in each question's standing take of a completed response still `pending` with no `artifactArchive` entry; a replaced take is the student's to drop. */
export function pendingArtifactsWithoutArchive(
  data: Doc | undefined
): string[] {
  if (!data || data.status !== 'completed' || !Array.isArray(data.answers))
    return [];
  const archive = isDoc(data.artifactArchive) ? data.artifactArchive : {};
  const ids: string[] = [];
  for (const answer of representativeAnswers(data.answers as unknown[])) {
    const artifacts = answer.artifacts;
    if (!Array.isArray(artifacts)) continue;
    for (const a of artifacts as unknown[]) {
      if (!isDoc(a) || a.uploadState !== 'pending') continue;
      if (isMintedArtifactId(a.id) && !Object.hasOwn(archive, a.id))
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
