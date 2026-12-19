import { createContext } from 'react';
import type { QuizResponse } from '@/types';

export const AssignedResponsesFixture = createContext<Record<
  string,
  QuizResponse[]
> | null>(null);
