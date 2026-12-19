import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';

export const useShowSparty = (): boolean => {
  const auth = useContext(AuthContext);
  return !!auth && auth.spartyEnabled;
};
