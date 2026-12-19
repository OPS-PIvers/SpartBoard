import { createContext } from 'react';
import type { LandingRow } from '@/utils/studentLanding';

/** Up next rows with results ready show View results beside New attempt, and the Overview lists recent results. */
export interface LandingResults {
  ready: (row: LandingRow) => boolean;
}

/** Null keeps the page as it was before results shortcuts. */
export const LandingResultsContext = createContext<LandingResults | null>(null);
