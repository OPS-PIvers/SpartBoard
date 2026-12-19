import type { GuidedLearningWatchPace, StudentOverride } from '@/types';
import { applyTimeMultiplier } from '@/utils/applyTimeMultiplier';

export const ZOOM_MS = 900;
export const ZOOM_EASE = 'cubic-bezier(0.33, 0, 0.2, 1)';
export const CALLOUT_IN_MS = 280;
export const SLIDE_MS = 500;
export const WATCH_MIN_STEP_S = 3;
export const READING_WPM = 180;
export const READING_PAD_S = 1.5;
export const CALM_PACE_FACTOR = 1.3;

export const LEARNER_SPEEDS = [0.5, 1, 1.5] as const;
export type LearnerSpeed = (typeof LEARNER_SPEEDS)[number];

export interface MotionOptions {
  speed: number;
  reducedMotion: boolean;
}

const clamp = (n: number, lo: number, hi: number): number =>
  Math.min(Math.max(n, lo), hi);

export function motionMs(baseMs: number, opts: MotionOptions): number {
  if (opts.reducedMotion) return 0;
  const speed = opts.speed > 0 ? opts.speed : 1;
  return Math.round(baseMs / speed);
}

export function cursorMs(distancePx: number, opts: MotionOptions): number {
  return motionMs(clamp(250 + Math.max(0, distancePx) * 0.9, 600, 1100), opts);
}

export function countWords(text: string | undefined): number {
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

export function readingTimeS(text: string | undefined): number {
  return (countWords(text) / READING_WPM) * 60 + READING_PAD_S;
}

export interface StepDurationInput {
  autoAdvanceDuration?: number;
  label?: string;
  text?: string;
}

export interface StepDurationOptions {
  timeMultiplier?: StudentOverride['timeMultiplier'];
  speed?: number;
  watchPace?: GuidedLearningWatchPace;
}

export function stepDurationMs(
  step: StepDurationInput,
  opts: StepDurationOptions = {}
): number {
  if (step.autoAdvanceDuration === 0) return 0;
  const baseS = Math.max(
    step.autoAdvanceDuration ??
      readingTimeS([step.label, step.text].filter(Boolean).join(' ')),
    WATCH_MIN_STEP_S
  );
  const scaled = applyTimeMultiplier(baseS * 1000, opts.timeMultiplier);
  if (!Number.isFinite(scaled) || scaled <= 0) return 0;
  const speed = opts.speed && opts.speed > 0 ? opts.speed : 1;
  const pace = opts.watchPace === 'calm' ? CALM_PACE_FACTOR : 1;
  return Math.round((scaled / speed) * pace);
}
