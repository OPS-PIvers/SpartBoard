import type { GuidedLearningInteractionType } from '@/types';

export const INTERACTION_ORDER: readonly GuidedLearningInteractionType[] = [
  'text-popover',
  'tooltip',
  'audio',
  'video',
  'pan-zoom',
  'pan-zoom-spotlight',
  'spotlight',
  'question',
];
