import { useAppVersion } from '@/hooks/useAppVersion';
import { useForceReload } from '@/hooks/useForceReload';
import { useStudentFeatureOpen } from '@/hooks/useStudentGrades';

/** Teacher app: reloads a must-reload tab at a safe moment when the flag is on. */
export const ForceReloadWatcher = ({ enabled }: { enabled: boolean }) => {
  const { mustReload, servedMinBuild } = useAppVersion();
  useForceReload({ enabled, mustReload, servedMinBuild });
  return null;
};

/** Student hub pages: polls only once the flag is Public, so student tabs stay quiet while it is admin-only. */
export const StudentForceReloadWatcher = () => {
  const open = useStudentFeatureOpen('force-reload-stale');
  return open ? <ForceReloadWatcher enabled /> : null;
};
