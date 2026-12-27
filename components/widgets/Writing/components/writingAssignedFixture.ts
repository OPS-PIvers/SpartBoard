import { createContext } from 'react';
import type { WritingAssignmentSession } from '@/types';

export interface WritingClassCounts {
  turnedIn: number;
  returned: number;
  working?: number;
}

export type WritingGradingField = Pick<WritingAssignmentSession, 'grading'>;

export const WritingAssignedFixture = createContext<{
  counts: Record<string, Record<string, WritingClassCounts>>;
  grading: Record<string, WritingGradingField>;
} | null>(null);
