import { useEffect } from 'react';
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
  const on =
    !!user && isAdmin === false && !isStudentRole && globalPermissionsLoaded
      ? PREVIEW_IDS.filter((id) => canAccessFeature(id)).join(',')
      : '';
  useEffect(() => {
    if (on) reportPreviewReach(on.split(',') as GlobalFeature[]);
  }, [on]);
}
