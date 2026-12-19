import { useContext, useSyncExternalStore } from 'react';
import { DashboardCanvasStoreContext } from '@/context/dashboardCanvasStore';
import { useIsMobile } from '@/hooks/useIsMobile';

const noopSubscribe = () => () => undefined;

export function useCanRunLiveTour(): boolean {
  const isMobile = useIsMobile();
  const store = useContext(DashboardCanvasStoreContext);
  const onBoard = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    () => !!store?.getState().activeDashboard
  );
  return onBoard && !isMobile;
}
