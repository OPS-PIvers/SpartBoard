import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';

export const useLinksEnabled = (): boolean =>
  useContext(AuthContext)?.canAccessFeature('widget-links') ?? false;
