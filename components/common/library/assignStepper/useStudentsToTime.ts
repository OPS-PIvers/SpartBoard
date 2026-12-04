import { useContext, useMemo } from 'react';
import type { ClassRoster } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import type { AvailabilityStudent } from '@/utils/assignAvailability';
import { studentsToTime, type AssignClassesValue } from './assignClassesValue';

/** The picked students the When step offers a time each (`student-times-assign`); undefined hides the choice. */
export function useStudentsToTime(
  classes: AssignClassesValue | null | undefined,
  rosters: readonly ClassRoster[],
  off = false
): AvailabilityStudent[] | undefined {
  const auth = useContext(AuthContext);
  const on = !off && !!auth?.canAccessFeature('student-times-assign');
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
