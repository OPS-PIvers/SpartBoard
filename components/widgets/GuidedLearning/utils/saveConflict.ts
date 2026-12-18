import type { GuidedLearningSet } from '@/types';

export interface GuidedLearningSaveGuard {
  expectedUpdatedAt: number | undefined;
}

export interface GuidedLearningLatestSet {
  set: GuidedLearningSet;
  updatedAt: number;
}

export interface GuidedLearningStoredRevision {
  updatedAt: number;
  byClaude: boolean;
  loadLatest: () => Promise<GuidedLearningLatestSet>;
}

export type GuidedLearningRevisionWatch = (
  onRevision: (revision: GuidedLearningStoredRevision) => void
) => () => void;

export class GuidedLearningSaveConflictError extends Error {
  constructor(readonly loadLatest: () => Promise<GuidedLearningLatestSet>) {
    super('This set was edited elsewhere since you opened it.');
    this.name = 'GuidedLearningSaveConflictError';
  }
}

export function isStaleRevision(
  stored: { updatedAt?: unknown } | undefined,
  guard: GuidedLearningSaveGuard | undefined
): boolean {
  if (!stored || guard?.expectedUpdatedAt === undefined) return false;
  return stored.updatedAt !== guard.expectedUpdatedAt;
}
