import { useAppVersion } from '@/hooks/useAppVersion';
import { useForceReload } from '@/hooks/useForceReload';

export const ForceReloadWatcher = () => {
  const { mustReload, servedMinBuild } = useAppVersion();
  useForceReload({ enabled: true, mustReload, servedMinBuild });
  return null;
};
