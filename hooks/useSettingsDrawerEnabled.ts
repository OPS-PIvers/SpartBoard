import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';

export function useSettingsDrawerEnabled(): boolean {
  return useContext(AuthContext) !== undefined;
}
