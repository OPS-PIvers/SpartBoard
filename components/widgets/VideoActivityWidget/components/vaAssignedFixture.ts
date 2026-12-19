import { createContext } from 'react';
import type { VideoActivityQuestion, VideoActivityResponse } from '@/types';

export const VaAssignedFixture = createContext<{
  responses: Record<string, VideoActivityResponse[]>;
  questions: Record<string, VideoActivityQuestion[]>;
} | null>(null);
