import React, { useMemo } from 'react';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useAuth } from '@/context/useAuth';
import { useRosters } from '@/hooks/useRosters';

export const WebTourEditorRosters: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user } = useAuth();
  const { rosters } = useRosters(user);
  const value = useMemo(
    () =>
      ({ rosters }) as unknown as React.ContextType<typeof DashboardContext>,
    [rosters]
  );
  return (
    <DashboardContext.Provider value={value}>
      {children}
    </DashboardContext.Provider>
  );
};
