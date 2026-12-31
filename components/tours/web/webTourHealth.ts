import {
  stepStateOf,
  type WebStepState,
  type WebTourFieldStats,
} from '@/functions/src/shared/tour/webTourHealthRule';

export {
  ALERT_AFTER_RUNS,
  parseWeak,
  webFieldStatsOf,
  type WeakClue,
  type WeakCounts,
  type WebStepState,
  type WebTourFieldStats,
} from '@/functions/src/shared/tour/webTourHealthRule';

export function webStepState(
  stepId: string,
  stats: WebTourFieldStats | null
): WebStepState {
  if (!stats) return 'ok';
  const w = stats.weak.get(stepId);
  return stepStateOf(
    stats.misses.get(stepId) ?? 0,
    w ? w.text + w.css + w.score : 0
  );
}
