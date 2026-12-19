export function normalizePoolTitle(title: string): string {
  return title.toLowerCase().replace(/\s+/g, ' ').trim();
}

interface PoolLibraryEntry {
  title: string;
  syncGroupId: string;
  deletedAt?: number | null;
}

export function findPoolGroupByTitle<T extends PoolLibraryEntry>(
  entries: readonly T[],
  quizTitle: string
): T | undefined {
  const key = normalizePoolTitle(quizTitle);
  if (!key) return undefined;
  return entries.find(
    (e) => e.deletedAt == null && normalizePoolTitle(e.title) === key
  );
}

export interface ResolvePoolArgs {
  quizSyncGroupId?: string;
  quizTitle: string;
  libraryEntries: readonly PoolLibraryEntry[];
}

export function resolvePlcPoolSyncGroupId(
  args: ResolvePoolArgs
): string | undefined {
  const { quizSyncGroupId, quizTitle, libraryEntries } = args;
  if (
    quizSyncGroupId &&
    libraryEntries.some(
      (e) => e.deletedAt == null && e.syncGroupId === quizSyncGroupId
    )
  ) {
    return quizSyncGroupId;
  }
  return findPoolGroupByTitle(libraryEntries, quizTitle)?.syncGroupId;
}

interface PoolAssessmentCandidate {
  syncGroupId: string;
  title: string;
  sourceQuizId?: string;
}

export function rankPoolCandidates<T extends PoolAssessmentCandidate>(
  assessments: readonly T[],
  target: { quizId: string; title: string }
): T[] {
  const key = normalizePoolTitle(target.title);
  const rank = (a: T): number =>
    a.sourceQuizId && a.sourceQuizId === target.quizId
      ? 0
      : normalizePoolTitle(a.title) === key
        ? 1
        : 2;
  return assessments
    .map((a, i) => ({ a, i, r: rank(a) }))
    .sort((x, y) => x.r - y.r || x.i - y.i)
    .map((x) => x.a);
}
