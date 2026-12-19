
import { createContext, useContext } from 'react';

export interface TeamShellActions {
  openLayoutEditor?: () => void;
  openMyItems?: () => void;
}

export const TeamShellActionsContext = createContext<TeamShellActions>({});

export function useTeamShellActions(): TeamShellActions {
  return useContext(TeamShellActionsContext);
}
