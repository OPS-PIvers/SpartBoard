import React, { useCallback, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { spaNavigate } from '@/utils/plcPath';
import { SUPPORT_STAFF_RUN_FEATURE_ID } from '@/utils/supportStaff/contract';
import { listSupportStaff, removeSupportStaff } from '@/utils/supportStaff/api';
import {
  fetchTeacherSharedSets,
  saveSharedAccommodations,
  setStartHold,
} from '@/utils/supportStaff/sharedAccommodations';
import {
  teacherSetsForStudent,
  type StudentSupportsSource,
} from '@/utils/supportStaff/studentSupports';
import { StudentSupportsPage } from './StudentSupportsPage';

export const STUDENT_SUPPORTS_PATH = '/student-supports';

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
        loadAll: fetchTeacherSharedSets,
        load: async (key) =>
          teacherSetsForStudent(await fetchTeacherSharedSets(), key, uid),
        save: saveSharedAccommodations,
        ...(run ? { setStartHold } : {}),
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
