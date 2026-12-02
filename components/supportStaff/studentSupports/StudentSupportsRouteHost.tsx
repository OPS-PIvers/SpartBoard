import React, { useCallback, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { refreshTeacherSharedSets } from '@/hooks/useTeacherSharedAccommodations';
import { spaNavigate } from '@/utils/plcPath';
import { listSupportStaff, removeSupportStaff } from '@/utils/supportStaff/api';
import {
  fetchTeacherSharedSets,
  saveSharedAccommodations,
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
      },
    }),
    [uid]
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
