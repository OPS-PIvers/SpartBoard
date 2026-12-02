import { useEffect, useMemo } from 'react';
import { useAuth } from '@/context/useAuth';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import type { GlobalFeature } from '@/types';
import { reportPreviewReach } from '@/utils/previewUsage';

const PREVIEW_IDS = (Object.keys(FEATURE_DEFAULTS) as GlobalFeature[]).filter(
  (id) => FEATURE_DEFAULTS[id].stage === 'preview'
);

/** Reports, once a day, which previews a signed-in teacher has on. */
export function usePreviewReach(): void {
  const {
    user,
    isAdmin,
    isStudentRole,
    globalPermissionsLoaded,
    canAccessFeature,
  } = useAuth();
  const signedInTeacher =
    !!user && isAdmin === false && !isStudentRole && globalPermissionsLoaded;
  const on = useMemo(
    () =>
      signedInTeacher
        ? PREVIEW_IDS.filter((id) => canAccessFeature(id)).join(',')
        : '',
    [signedInTeacher, canAccessFeature]
  );
  useEffect(() => {
    if (on) reportPreviewReach(on.split(',') as GlobalFeature[]);
  }, [on]);
}
