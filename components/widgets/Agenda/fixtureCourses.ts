import { createContext } from 'react';
import type { Course } from '@/utils/course/contract';

export const AgendaFixtureContext = createContext<{
  courses: Course[];
  deckSrcDoc: string;
} | null>(null);
