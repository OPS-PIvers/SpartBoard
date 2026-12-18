import { createContext, type ReactNode } from 'react';

export const LandingRowExtrasContext = createContext<
  ((compositeId: string) => ReactNode) | null
>(null);
