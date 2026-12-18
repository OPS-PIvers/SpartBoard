import type React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export type AssignStepId =
  | 'classes'
  | 'modifications'
  | 'when'
  | 'attempts'
  | 'integrity'
  | 'feedback'
  | 'video'
  | 'check'
  | 'cards'
  | 'speak'
  | 'study'
  | 'sheets'
  | 'written'
  | 'writing'
  | 'wall'
  | 'sharing';

export type GroupStepId =
  'group-students' | 'group-symbol' | 'group-schedule' | 'group-settings';

export type AccommodationStepId =
  'acc-class' | 'acc-questions' | 'acc-time' | 'acc-help' | 'acc-focus';

export type StepperStepId = AssignStepId | GroupStepId | AccommodationStepId;

export type AssignActivity =
  'quiz' | 'video' | 'gl' | 'flashcards' | 'miniapp' | 'writing';

export type AssignKind = 'work' | 'resource';

export interface AssignStepContext {
  kind: AssignKind;
  live?: boolean;
  inPlc?: boolean;
  speak?: boolean;
  rules?: boolean;
  videoAnswerRows?: boolean;
}

export interface AssignStepDef {
  id: StepperStepId;
  title: string;
  value: string;
  body: React.ReactNode;
  disabled?: boolean;
  anchor?: TourAnchorAttrs;
  continueAnchor?: TourAnchorAttrs;
}

const effectiveKind = (
  activity: AssignActivity,
  kind: AssignKind
): AssignKind =>
  activity === 'quiz' || activity === 'video' || activity === 'writing'
    ? 'work'
    : kind;

export function getAssignSteps(
  activity: AssignActivity,
  ctx: AssignStepContext
): AssignStepId[] {
  const steps: AssignStepId[] = ['classes', 'when'];
  if (effectiveKind(activity, ctx.kind) === 'resource') {
    if (activity === 'flashcards') steps.push('study');
    if (activity === 'flashcards' && ctx.speak) steps.push('speak');
    return steps;
  }
  if (activity === 'quiz') steps.push('attempts', 'integrity', 'feedback');
  if (activity === 'video' && ctx.rules && !ctx.live) {
    steps.push('attempts', 'video', 'integrity');
    if (ctx.videoAnswerRows) steps.push('feedback');
  }
  if (activity === 'flashcards') {
    steps.push('cards', 'check', 'attempts', 'integrity', 'feedback');
  }
  if (activity === 'writing') steps.push('writing', 'integrity');
  if (
    (activity === 'quiz' ||
      activity === 'video' ||
      activity === 'flashcards') &&
    ctx.inPlc
  ) {
    steps.push('sharing');
  }
  return steps;
}

const TITLES: Record<AssignStepId, string> = {
  classes: 'Classes',
  modifications: 'Modifications',
  when: 'When',
  attempts: 'Attempts and order',
  integrity: 'Quiz integrity',
  feedback: 'What students see',
  video: 'Video',
  check: 'Mode',
  cards: 'Cards',
  speak: 'Speak',
  study: 'Study settings',
  sheets: 'Response sheets',
  written: 'Written answers',
  writing: 'Writing rules',
  wall: 'Wall rules',
  sharing: 'Sharing',
};

export function getAssignStepTitle(
  id: AssignStepId,
  activity: AssignActivity,
  ctx: AssignStepContext
): string {
  if (id === 'classes' && activity === 'video' && ctx.live) return 'Class';
  if (
    id === 'integrity' &&
    (activity === 'video' ||
      activity === 'flashcards' ||
      activity === 'writing')
  )
    return 'Integrity';
  if (id === 'feedback' && activity === 'quiz') return 'Results';
  if (id === 'when' && effectiveKind(activity, ctx.kind) === 'resource') {
    return 'Available';
  }
  return TITLES[id];
}
