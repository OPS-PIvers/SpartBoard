import type { GuidedLearningSet } from '@/types';
import {
  stepVerdict,
  tourHealthOf,
  type TourFieldStats,
} from '@/components/tours/tourHealth';

export function tourNeedsAttention(
  set: GuidedLearningSet,
  field: TourFieldStats | null = null
): boolean {
  return tourHealthOf(set).some(
    (health) =>
      stepVerdict(health, set.tourSetup, field, undefined).state !== 'ok'
  );
}
