import type React from 'react';
import { CheckCircle2, ListChecks, Percent } from 'lucide-react';
import type { PublishScoresVisibility } from './PublishScoresModal';
import type { WrittenReturnMode } from '@/types';

export interface VisibilityOption {
  id: PublishScoresVisibility;
  title: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const PUBLISH_LEVEL_OPTIONS: VisibilityOption[] = [
  {
    id: 'score-only',
    title: 'Score only',
    Icon: Percent,
  },
  {
    id: 'score-and-responses',
    title: 'Score & Responses',
    Icon: ListChecks,
  },
  {
    id: 'score-responses-and-answers',
    title: 'Score, Responses, & Answers',
    Icon: CheckCircle2,
  },
];

export const ANSWERS_HELD_KEY = 'publishScores.answersHeld';
export const ANSWERS_HELD_TEXT =
  'Students with attempts left see correct answers after their last attempt or when the quiz ends.';

export const WRITTEN_RETURN_OPTIONS: ReadonlyArray<{
  id: WrittenReturnMode;
  title: string;
}> = [
  { id: 'handwriting', title: 'Handwriting' },
  { id: 'typed', title: 'Typed' },
  { id: 'both', title: 'Both' },
];
