import type { GuidedLearningSet } from '@/types';
import {
  checkPasses,
  currentCheckResults,
  isConfirmedWeak,
} from './webStepReview';
import { hubStepsOf } from './webTourHub';
import { webStepState, type WebTourFieldStats } from './webTourHealth';

export type StepProblem = 'not-found' | 'many' | 'unsure' | 'missed' | 'weak';

export interface StepStatusRow {
  stepId: string;
  index: number;
  label: string;
  page: string;
  problem: StepProblem | null;
  runs?: { hit: number; of: number };
}

export type TourStatus = 'passed' | 'issues' | 'unchecked';

export function stepStatusRows(
  set: GuidedLearningSet,
  field: WebTourFieldStats | null
): StepStatusRow[] {
  const results = currentCheckResults(set);
  return hubStepsOf(set.steps).map((step, index) => {
    const base = {
      stepId: step.id,
      index,
      label: step.label?.trim() ?? '',
      page: step.web.urlPattern,
    };
    const result = results?.[step.id];
    if (result === 'none') return { ...base, problem: 'not-found' };
    if (result === 'ambiguous') return { ...base, problem: 'many' };
    if (result === 'weak' && !isConfirmedWeak(set.webTourChecked, step))
      return { ...base, problem: 'unsure' };
    const state = webStepState(step.id, field);
    if (state === 'ok' || !field) return { ...base, problem: null };
    const weak = field.weak.get(step.id);
    const hit =
      state === 'missed'
        ? (field.misses.get(step.id) ?? 0)
        : weak
          ? weak.text + weak.css + weak.score
          : 0;
    return {
      ...base,
      problem: state === 'missed' ? 'missed' : 'weak',
      runs: { hit, of: field.runs },
    };
  });
}

export function tourStatus(
  set: GuidedLearningSet,
  rows: readonly StepStatusRow[]
): TourStatus {
  if (rows.some((r) => r.problem)) return 'issues';
  return checkPasses(set) ? 'passed' : 'unchecked';
}
