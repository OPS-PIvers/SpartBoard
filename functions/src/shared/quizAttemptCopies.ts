export interface AttemptCopyInfo {
  n: number;
  closed: boolean;
  submittedAt: number | null;
}

export interface LiveAttemptInfo {
  latest: number;
  completed: boolean;
  submittedAt: number | null;
  unlocked: boolean;
  unlockedAt: number | null;
}

function belongsToLive(live: LiveAttemptInfo, copy: AttemptCopyInfo): boolean {
  if (live.submittedAt !== null && copy.submittedAt === live.submittedAt)
    return true;
  if (copy.closed || copy.n < live.latest) return false;
  if (live.unlocked) return true;
  return copy.submittedAt === null
    ? live.completed && live.submittedAt === null
    : live.unlockedAt !== null && live.unlockedAt > copy.submittedAt;
}

export const earlierAttemptCopies = <C extends AttemptCopyInfo>(
  live: LiveAttemptInfo,
  copies: readonly C[]
): C[] =>
  copies.filter((copy) => !belongsToLive(live, copy)).sort((a, b) => b.n - a.n);
