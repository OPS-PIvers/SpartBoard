import type { GuidedLearningStep, TourReview } from '@/types';
import { tourPlaytestKey } from '@/components/tours/tourPlaytest';

export const newestOpenNote = (
  review: TourReview | null | undefined,
  steps: readonly Pick<GuidedLearningStep, 'id'>[]
): number | null => {
  if (!review) return null;
  const ids = new Set(steps.map((s) => s.id));
  const times = [
    ...(review.tourNote ? [review.tourNote.at] : []),
    ...Object.entries(review.stepNotes ?? {})
      .filter(([id]) => ids.has(id))
      .map(([, note]) => note.at),
  ];
  return times.length > 0 ? Math.max(...times) : null;
};

export const liveCheckNeeded = (
  review: TourReview | null | undefined,
  steps: readonly Pick<GuidedLearningStep, 'id' | 'tour'>[]
): boolean => {
  const noted = newestOpenNote(review, steps);
  if (noted === null) return false;
  const played = review?.playtest;
  return !(
    played &&
    played.fingerprint === tourPlaytestKey(steps) &&
    played.at > noted &&
    played.steps.every((s) => s.result !== 'not-reached')
  );
};
