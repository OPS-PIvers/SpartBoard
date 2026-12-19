import type { ClassColor } from '@/utils/studentClassColors';

export interface LandingClass {
  classId: string;
  name: string;
  teachers: string;
  square: string;
  periodLabel?: string;
  color: ClassColor;
}

export type LandingTab = 'assignments' | 'resources' | 'completed';
