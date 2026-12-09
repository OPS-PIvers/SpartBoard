// Turns a Guided Learning step into what a student's player gets: no answer keys, choices shuffled.

import type {
  GuidedLearningPublicStep,
  GuidedLearningQuestionType,
  GuidedLearningStep,
} from '@/types';

function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Convert a full step to a student-safe public step (strips answer keys, shuffles choices) */
export function toPublicStep(
  step: GuidedLearningStep
): GuidedLearningPublicStep {
  const base: GuidedLearningPublicStep = {
    id: step.id,
    xPct: step.xPct,
    yPct: step.yPct,
    imageIndex: step.imageIndex,
    label: step.label,
    interactionType: step.interactionType,
    hideStepNumber: step.hideStepNumber,
    hotspotAlwaysHidden: step.hotspotAlwaysHidden,
    showOverlay: step.showOverlay,
    tooltipPosition: step.tooltipPosition,
    tooltipOffset: step.tooltipOffset,
    text: step.text,
    audioUrl: step.audioUrl,
    videoUrl: step.videoUrl,
    panZoomScale: step.panZoomScale,
    spotlightRadius: step.spotlightRadius,
    bannerTone: step.bannerTone,
    autoAdvanceDuration: step.autoAdvanceDuration,
    region: step.region,
    calloutPin: step.calloutPin,
    calloutWidthPct: step.calloutWidthPct,
    calloutScale: step.calloutScale,
    calloutTone: step.calloutTone,
    calloutAlign: step.calloutAlign,
    calloutBox: step.calloutBox,
    cursor: step.cursor,
    // Playback fields only; `tour` is teacher-only and never mirrored.
    narration: step.narration
      ? {
          url: step.narration.url,
          durationMs: step.narration.durationMs,
          voice: step.narration.voice,
        }
      : undefined,
  };

  if (step.question) {
    const q = step.question;
    const type: GuidedLearningQuestionType = q.type;

    if (type === 'multiple-choice' && q.choices) {
      base.question = {
        type,
        text: q.text,
        choices: shuffleArray(q.choices),
      };
    } else if (type === 'matching' && q.matchingPairs) {
      const lefts = q.matchingPairs.map((p) => p.left);
      const rights = q.matchingPairs.map((p) => p.right);
      base.question = {
        type,
        text: q.text,
        matchingLeft: shuffleArray(lefts),
        matchingRight: shuffleArray(rights),
      };
    } else if (type === 'sorting' && q.sortingItems) {
      base.question = {
        type,
        text: q.text,
        sortingItems: shuffleArray(q.sortingItems),
      };
    }
  }

  return base;
}
