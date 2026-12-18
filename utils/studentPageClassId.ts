import type { ClassRoster } from '@/types';

export function studentPageClassId(
  roster: Pick<ClassRoster, 'classlinkClassId' | 'testClassId'>
): string | null {
  return roster.classlinkClassId ?? roster.testClassId ?? null;
}
