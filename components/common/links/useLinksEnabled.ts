import { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';

/** Whether this teacher can link words in To-Dos and Text; off where no sign-in is mounted. */
export const useLinksEnabled = (): boolean =>
  useContext(AuthContext)?.canAccessFeature('widget-links') ?? false;
