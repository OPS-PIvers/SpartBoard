import { useAppVersion } from '@/hooks/useAppVersion';
import { useForceReload } from '@/hooks/useForceReload';

/** Reloads a must-reload tab at a safe moment; used by the teacher app and student hub pages. */
export const ForceReloadWatcher = () => {
  const { mustReload, servedMinBuild } = useAppVersion();
  useForceReload({ enabled: true, mustReload, servedMinBuild });
  return null;
};
