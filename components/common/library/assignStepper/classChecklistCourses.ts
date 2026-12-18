import { createContext } from 'react';
import type { Course } from '@/utils/course/contract';

export const ClassChecklistCoursesContext = createContext<
  readonly Course[] | null
>(null);
