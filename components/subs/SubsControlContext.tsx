import { createContext, useContext } from 'react';
import type { SubRosterStatus } from '@/hooks/useSubstituteRosters';

export interface SubsControlContextValue {
  resetWidgets: () => void;
  rosterStatus: SubRosterStatus;
  loadRosters: () => Promise<void>;
}

export const SubsControlContext = createContext<SubsControlContextValue | null>(
  null
);

export function useSubsControl(): SubsControlContextValue {
  const ctx = useContext(SubsControlContext);
  if (!ctx) {
    throw new Error(
      'useSubsControl must be used inside <SubsDashboardProvider />'
    );
  }
  return ctx;
}
