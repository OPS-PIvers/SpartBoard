import { GuidedLearningSet, GuidedLearningStep } from '@/types';
import { ImageOffset, toImageSpotlightRadiusPct } from './imageUtils';
import { stepUsesCalloutBox, stepUsesCalloutStyle } from './calloutStyle';

type LegacyGuidedLearningSet = GuidedLearningSet & {
  imageUrl?: string;
  imagePath?: string;
};

export const GL_SET_SCHEMA_VERSION = 5;

export const GL_SET_CALLOUT_STYLE_SCHEMA_VERSION = 4;

export const GL_SET_BASE_SCHEMA_VERSION = 3;

export function requiredSchemaVersion(
  set: Pick<GuidedLearningSet, 'steps'>
): number {
  if (set.steps.some(stepUsesCalloutBox)) return GL_SET_SCHEMA_VERSION;
  return set.steps.some(stepUsesCalloutStyle)
    ? GL_SET_CALLOUT_STYLE_SCHEMA_VERSION
    : GL_SET_BASE_SCHEMA_VERSION;
}

export function isGuidedLearningSetV2(
  set: Pick<GuidedLearningSet, 'schemaVersion'>
): boolean {
  return (set.schemaVersion ?? 1) >= 2;
}

export function isGuidedLearningSetV3(
  set: Pick<GuidedLearningSet, 'schemaVersion'>
): boolean {
  return (set.schemaVersion ?? 1) >= 3;
}

export function stepUsesSpotlight(step: GuidedLearningStep): boolean {
  return (
    step.interactionType === 'spotlight' ||
    step.interactionType === 'pan-zoom-spotlight'
  );
}

export interface SlideMeasurement {
  imgOffset: ImageOffset;
  containerWidth: number;
  containerHeight: number;
}

export function convertLegacySpotlightRadii(
  steps: GuidedLearningStep[],
  measurements: ReadonlyMap<number, SlideMeasurement>
): GuidedLearningStep[] | null {
  const out: GuidedLearningStep[] = [];
  for (const step of steps) {
    if (!stepUsesSpotlight(step)) {
      out.push(step);
      continue;
    }
    const m = measurements.get(step.imageIndex);
    if (!m) return null;
    const radius = toImageSpotlightRadiusPct(
      step.spotlightRadius ?? 25,
      m.imgOffset,
      m.containerWidth,
      m.containerHeight
    );
    out.push({ ...step, spotlightRadius: Math.round(radius * 100) / 100 });
  }
  return out;
}

export function normalizeGuidedLearningSet(
  input: GuidedLearningSet
): GuidedLearningSet {
  const legacy = input as LegacyGuidedLearningSet;

  const imageUrls =
    input.imageUrls && input.imageUrls.length > 0
      ? input.imageUrls
      : legacy.imageUrl
        ? [legacy.imageUrl]
        : [];

  const imagePaths =
    input.imagePaths && input.imagePaths.length > 0
      ? input.imagePaths
      : legacy.imagePath
        ? [legacy.imagePath]
        : undefined;

  const lastImageIndex = Math.max(imageUrls.length - 1, 0);
  const steps: GuidedLearningStep[] = (input.steps ?? []).map((step) => ({
    ...step,
    imageIndex: Math.min(
      Math.max(step.imageIndex ?? 0, 0),
      imageUrls.length > 0 ? lastImageIndex : 0
    ),
    xPct: step.xPct ?? 50,
    yPct: step.yPct ?? 50,
    showOverlay: step.showOverlay ?? 'none',
  }));

  return {
    ...input,
    imageUrls,
    imagePaths,
    steps,
  };
}
