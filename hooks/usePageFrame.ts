import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';

export const usePageFrame = (): boolean =>
  useContext(AuthContext)?.canAccessFeature('page-frame') ?? false;
