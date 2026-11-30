/**
 * Default + reader for the behavior settings that travel with a VideoActivity.
 * Mirrors `utils/quizBehavior.ts` for the VA widget.
 */

import type {
  VideoActivityBehaviorSettings,
  VideoActivityMetadata,
} from '@/types';

/** Recursively freeze so the shared default can't be mutated in place. */
const deepFreeze = <T>(o: T): T => {
  for (const v of Object.values(o as Record<string, unknown>)) {
    if (v && typeof v === 'object') deepFreeze(v);
  }
  return Object.freeze(o);
};

// Frozen because `getVideoActivityBehavior` hands this same reference back when
// an activity has no behavior; freezing turns any accidental in-place mutation
// into a loud error instead of silently corrupting the shared default.
export const DEFAULT_VA_BEHAVIOR: VideoActivityBehaviorSettings = deepFreeze({
  sessionMode: 'teacher',
  sessionOptions: {
    tabWarningsEnabled: true,
    showResultToStudent: false,
    showCorrectAnswerToStudent: false,
    showCorrectOnBoard: false,
    shuffleQuestions: false,
    shuffleAnswerOptions: true,
    rewindOnIncorrectSeconds: 0,
    pointPenaltyOnIncorrect: 0,
    scoreVisibility: 'score-only',
  },
  attemptLimit: 1,
});

export function getVideoActivityBehavior(
  meta: Pick<VideoActivityMetadata, 'behavior'>
): VideoActivityBehaviorSettings {
  return meta.behavior ?? DEFAULT_VA_BEHAVIOR;
}
