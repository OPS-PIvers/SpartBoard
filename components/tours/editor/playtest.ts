import type {
  GuidedLearningSet,
  TourPlaytest,
  TourPlaytestResult,
} from '@/types';
import { tourPlaytestKey } from '@/components/tours/tourPlaytest';
import type { TourEditPlayback } from './tourEditStore';

export type PlayedResult = Exclude<TourPlaytestResult, 'not-reached'>;

export interface PlayLog {
  key: string;
  results: Map<string, PlayedResult>;
}

export const newPlayLog = (): PlayLog => ({ key: '', results: new Map() });

export function resultsFor(
  log: PlayLog,
  steps: GuidedLearningSet['steps']
): Map<string, PlayedResult> {
  const key = tourPlaytestKey(steps);
  if (key !== log.key) {
    log.key = key;
    log.results = new Map();
  }
  return log.results;
}

export function notePlayback(
  results: Map<string, PlayedResult>,
  steps: GuidedLearningSet['steps'],
  playback: TourEditPlayback
): void {
  for (const id of playback.missing) results.set(id, 'missing');
  const step = steps[playback.index];
  if (!step) return;
  const prev = results.get(step.id);
  if (playback.anchor === 'missing') results.set(step.id, 'missing');
  else if (playback.anchor === 'found')
    results.set(
      step.id,
      playback.blocked || prev === 'left' ? 'left' : 'found'
    );
}

export const buildPlaytest = (
  set: GuidedLearningSet,
  results: ReadonlyMap<string, PlayedResult>,
  by: string,
  at = Date.now()
): TourPlaytest => ({
  at,
  by,
  fingerprint: tourPlaytestKey(set.steps),
  steps: set.steps.map((s) => ({
    stepId: s.id,
    result: results.get(s.id) ?? 'not-reached',
  })),
});

export const keepsEarlier = (
  set: GuidedLearningSet,
  earlier: TourPlaytest | undefined,
  results: ReadonlyMap<string, PlayedResult>
): boolean => {
  if (!earlier || earlier.fingerprint !== tourPlaytestKey(set.steps))
    return false;
  const reached = earlier.steps.filter((s) => s.result !== 'not-reached');
  return reached.length > results.size;
};
