import { createContext, type ReactNode } from 'react';

/** Staff-only marks (score, New) at the end of a row, by compositeId; students never get one. */
export const LandingRowExtrasContext = createContext<
  ((compositeId: string) => ReactNode) | null
>(null);
