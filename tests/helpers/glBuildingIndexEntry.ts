import type {
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
} from '@/types';

export const toBuildingIndexEntry = (
  set: GuidedLearningSet
): GuidedLearningBuildingSetIndex => ({
  id: set.id,
  title: set.title,
  description: set.description ?? null,
  stepCount: set.steps.length,
  mode: set.mode,
  thumbnail: set.imageUrls[0] ?? '',
  createdAt: set.createdAt,
  updatedAt: set.updatedAt,
  hasLiveTour: set.mode === 'tour' || set.hasLiveTour === true,
  isHelpCenter: set.helpCenter === true,
  folderId: null,
  order: null,
});
