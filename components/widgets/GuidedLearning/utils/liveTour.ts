import type {
  GuidedLearningSet,
  GuidedLearningStep,
  GuidedLearningTourThumbnail,
  WebTourBinding,
} from '@/types';

export type WebTourStep = GuidedLearningStep & { web: WebTourBinding };

export const isWebTourSet = (
  set: Pick<GuidedLearningSet, 'surface'> | null | undefined
): boolean => set?.surface === 'web';

export const webTourStepsOf = (
  set: Pick<GuidedLearningSet, 'surface' | 'steps'>
): WebTourStep[] =>
  isWebTourSet(set) ? set.steps.filter((s): s is WebTourStep => !!s.web) : [];

export const isLiveTourSet = (set: Pick<GuidedLearningSet, 'mode'>): boolean =>
  set.mode === 'tour';

export const tourThumbnail = (
  step: Pick<GuidedLearningStep, 'tour'>
): GuidedLearningTourThumbnail | null =>
  step.tour?.thumbnail?.url ? step.tour.thumbnail : null;

export const freshTourThumbnail = (
  step: Pick<GuidedLearningStep, 'tour'>
): GuidedLearningTourThumbnail | null => {
  const thumb = tourThumbnail(step);
  return thumb && thumb.anchor === step.tour?.anchor ? thumb : null;
};

type PictureStep = Pick<GuidedLearningStep, 'tour' | 'imageIndex'>;
type PictureSet = Pick<GuidedLearningSet, 'imageUrls' | 'imageKinds'>;

const legacySlideUrl = (step: PictureStep, set: PictureSet): string | null => {
  const index = step.imageIndex ?? 0;
  const url = set.imageUrls?.[index];
  return url && set.imageKinds?.[index] !== 'video' ? url : null;
};

export const tourPictureUrl = (
  step: PictureStep,
  set: PictureSet
): string | null => tourThumbnail(step)?.url ?? legacySlideUrl(step, set);

export const freshTourPictureUrl = (
  step: PictureStep,
  set: PictureSet
): string | null =>
  tourThumbnail(step)
    ? (freshTourThumbnail(step)?.url ?? null)
    : legacySlideUrl(step, set);
