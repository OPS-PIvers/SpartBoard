import { createContext } from 'react';
import type { Course } from '@/functions/src/shared/course';

export const ClassChecklistCoursesContext = createContext<
  readonly Course[] | null
>(null);
