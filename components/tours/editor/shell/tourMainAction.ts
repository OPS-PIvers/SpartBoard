import type { TourPublishStatus } from '@/components/tours/tourSnapshot';

export type TourKind = 'live' | 'web';

export type TourMainState = 'write' | 'check' | 'publish' | 'published';

export type TourBlocker =
  | { kind: 'no-steps' }
  | { kind: 'needs-text'; count: number }
  | { kind: 'check-needed' }
  | { kind: 'checking' }
  | { kind: 'other'; label: string };

export interface TourMainInput {
  kind: TourKind;
  stepCount: number;
  stepsWithoutText: number;
  publish: TourPublishStatus | null;
  checkNeeded: boolean;
  checking?: boolean;
  canCheck?: boolean;
  other?: string | null;
  busy?: boolean;
}

export interface TourMainAction {
  state: TourMainState;
  disabled: boolean;
  blocker: TourBlocker | null;
}

export const stepNeedsText = (step: {
  label?: string;
  text?: string;
}): boolean => !step.label?.trim() && !step.text?.trim();

export function tourMainAction(input: TourMainInput): TourMainAction {
  const busy = !!input.busy;
  if (input.publish === 'published')
    return { state: 'published', disabled: true, blocker: null };
  if (input.stepCount === 0)
    return { state: 'publish', disabled: true, blocker: { kind: 'no-steps' } };
  if (input.stepsWithoutText > 0)
    return {
      state: 'write',
      disabled: busy,
      blocker: { kind: 'needs-text', count: input.stepsWithoutText },
    };
  if (input.checkNeeded) {
    const checking = !!input.checking;
    return {
      state: 'check',
      disabled: busy || checking || input.canCheck === false,
      blocker: checking ? { kind: 'checking' } : { kind: 'check-needed' },
    };
  }
  if (input.other)
    return {
      state: 'publish',
      disabled: true,
      blocker: { kind: 'other', label: input.other },
    };
  return {
    state: 'publish',
    disabled: busy || input.publish === null,
    blocker: null,
  };
}
