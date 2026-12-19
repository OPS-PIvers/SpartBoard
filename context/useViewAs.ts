import { useContext } from 'react';
import { ViewAsContext, ViewAsContextValue } from './ViewAsContextValue';

export const useViewAs = (): ViewAsContextValue | null =>
  useContext(ViewAsContext);
