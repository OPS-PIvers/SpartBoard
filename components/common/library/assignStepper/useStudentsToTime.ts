import { useMemo } from 'react';
import type { ClassRoster } from '@/types';
import type { AvailabilityStudent } from '@/utils/assignAvailability';
import { studentsToTime, type AssignClassesValue } from './assignClassesValue';

export function useStudentsToTime(
  classes: AssignClassesValue | null | undefined,
  rosters: readonly ClassRoster[],
  off = false
): AvailabilityStudent[] | undefined {
  const on = !off;
  return useMemo(
    () =>
      on && classes
        ? studentsToTime(
            classes,
            rosters.filter((r) => !r.loadError)
          )
        : undefined,
    [on, classes, rosters]
  );
}
