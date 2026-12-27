import { artifactCountsAsTake } from '@/utils/responseArtifacts';

export function selectRepresentativeAnswers<
  T extends { questionId: string; answeredAt?: number; takeIndex?: number },
>(answers: T[]): Map<string, T> {
  const sorted = [...answers].sort((a, b) => {
    const ai = a.takeIndex ?? 0;
    const bi = b.takeIndex ?? 0;
    if (ai !== bi) return bi - ai;
    return (a.answeredAt ?? 0) - (b.answeredAt ?? 0);
  });
  const byQuestion = new Map<string, T>();
  for (const a of sorted) {
    if (!byQuestion.has(a.questionId)) byQuestion.set(a.questionId, a);
  }
  return byQuestion;
}

export function countCommittedTakes<
  T extends {
    questionId: string;
    unresponded?: string;
    artifacts?: { id?: string; uploadState?: string }[];
  },
>(
  answers: T[],
  questionId: string,
  archive?: Record<
    string,
    { archiveStatus?: string; driveFileId?: string } | undefined
  >
): number {
  return answers.filter(
    (a) =>
      a.questionId === questionId &&
      !a.unresponded &&
      (a.artifacts ?? []).some((art) =>
        artifactCountsAsTake(art, art?.id ? archive?.[art.id] : undefined)
      )
  ).length;
}

export function nextTakeIndex<
  T extends { questionId: string; takeIndex?: number },
>(answers: T[], questionId: string): number {
  return (
    answers
      .filter((a) => a.questionId === questionId)
      .reduce((max, a) => Math.max(max, a.takeIndex ?? 0), 0) + 1
  );
}

export function findStoredTake<
  T extends {
    questionId: string;
    takeIndex?: number;
    artifacts?: { id: string; uploadState?: string }[];
  },
>(
  answers: T[] | undefined,
  questionId: string,
  artifactIds: readonly string[]
): { takeIndex: number; needsUpload: boolean } | null {
  const stored = answers?.find(
    (a) =>
      a.questionId === questionId &&
      a.artifacts?.some((art) => artifactIds.includes(art.id))
  );
  if (!stored) return null;
  return {
    takeIndex: stored.takeIndex ?? 1,
    needsUpload: (stored.artifacts ?? []).some(
      (art) => art.uploadState !== 'uploaded'
    ),
  };
}

const SLOT_CLOSING_REASONS = new Set(['passed', 'expired']);

export function isRecordingSlotClosed<
  T extends { questionId: string; unresponded?: string },
>(answers: T[], questionId: string): boolean {
  const forQuestion = answers.filter((a) => a.questionId === questionId);
  if (forQuestion.some((a) => !a.unresponded)) return false;
  return forQuestion.some(
    (a) =>
      a.unresponded !== undefined && SLOT_CLOSING_REASONS.has(a.unresponded)
  );
}
