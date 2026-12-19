import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useSubShareHost } from '@/context/SubShareHostContextValue';

export const useConnectionsEnabled = (): boolean => {
  const sub = useSubShareHost();
  return useContext(AuthContext) !== undefined && sub === null;
};
