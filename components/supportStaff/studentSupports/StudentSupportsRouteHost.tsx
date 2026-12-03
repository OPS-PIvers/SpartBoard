import React, { useCallback, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { refreshTeacherSharedSets } from '@/hooks/useTeacherSharedAccommodations';
import { spaNavigate } from '@/utils/plcPath';
import { SUPPORT_STAFF_RUN_FEATURE_ID } from '@/utils/supportStaff/contract';
import { listSupportStaff, removeSupportStaff } from '@/utils/supportStaff/api';
import {
  fetchTeacherSharedSets,
  saveSharedAccommodations,
  setStartHold,
  type SetStartHoldInput,
} from '@/utils/supportStaff/sharedAccommodations';
import {
  teacherSetsForStudent,
  type StudentSupportsSource,
} from '@/utils/supportStaff/studentSupports';
import { StudentSupportsPage } from './StudentSupportsPage';

export const STUDENT_SUPPORTS_PATH = '/student-supports';

/** `/student-supports`, mounted over the board inside the teacher shell like Caseload. */
export const StudentSupportsRouteHost: React.FC = () => {
  const { canAccessFeature, user } = useAuth();
  const { rosters } = useDashboard();
  const uid = user?.uid ?? '';
  const close = useCallback(() => spaNavigate('/'), []);
  const run = canAccessFeature(SUPPORT_STAFF_RUN_FEATURE_ID);
  const source = useMemo<StudentSupportsSource>(
    () => ({
      loadStaff: listSupportStaff,
      removeStaff: removeSupportStaff,
      accommodations: {
        load: async (key) =>
          teacherSetsForStudent(await fetchTeacherSharedSets(), key, uid),
        save: async (input) => {
          await saveSharedAccommodations(input);
          // Rosters read the same sets and pick up the change.
          void refreshTeacherSharedSets(uid);
        },
        ...(run
          ? {
              setStartHold: async (input: SetStartHoldInput) => {
                await setStartHold(input);
                void refreshTeacherSharedSets(uid);
              },
            }
          : {}),
      },
    }),
    [uid, run]
  );
  return (
    <StudentSupportsPage
      source={source}
      rosters={rosters}
      enabled={canAccessFeature('support-staff') && uid !== ''}
      onClose={close}
    />
  );
};
