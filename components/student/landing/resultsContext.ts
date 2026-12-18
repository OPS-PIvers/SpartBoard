import { createContext } from 'react';
import type { LandingRow } from '@/utils/studentLanding';

/** Where published results show outside the Completed tab; the options Paul is choosing between. */
export type ResultsLayout = 'row' | 'section' | 'both';

export interface LandingResults {
  /** Up next rows with results ready say View results instead of New attempt. */
  row: boolean;
  /** The Overview lists recent results under Up next. */
  section: boolean;
  ready: (row: LandingRow) => boolean;
}

/** Null keeps the page as it was before results shortcuts. */
export const LandingResultsContext = createContext<LandingResults | null>(null);
