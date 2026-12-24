import { createContext } from 'react';
import type { LandingRow } from '@/utils/studentLanding';

export const SchoolProfileBlockedContext = createContext(false);

export const needsSchoolProfile = ({
  assignment,
  anyBrowser,
}: Pick<LandingRow, 'assignment' | 'anyBrowser'>): boolean =>
  assignment.needsSchoolProfile === true &&
  assignment.override?.skipSchoolProfile !== true &&
  anyBrowser !== true;
