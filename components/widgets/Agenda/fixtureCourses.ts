import { createContext } from 'react';
import type { Course } from '@/functions/src/shared/course';

export const AgendaFixtureContext = createContext<{
  courses: Course[];
  deckSrcDoc: string;
} | null>(null);
