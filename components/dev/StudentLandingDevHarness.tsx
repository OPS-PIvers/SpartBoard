// The student landing v2 page on fixture data at /student-landing-dev (dev and auth-bypass builds only), for layout checks.

import React from 'react';
import { StudentLandingSample } from '@/components/student/landing/StudentLandingSample';
import type { LandingTab } from '@/components/student/landing/types';
import type { ResultsLayout } from '@/components/student/landing/resultsContext';
import { fixtureClassTop } from './classPageAgendaFixtures';

const readParam = (key: string): string | null =>
  new URLSearchParams(window.location.search).get(key);

export const StudentLandingDevHarness: React.FC = () => (
  <StudentLandingSample
    inClass={readParam('time') === 'class'}
    gradesEnabled={readParam('gb') === '1'}
    initialClassId={readParam('class')}
    initialTab={(readParam('tab') as LandingTab | null) ?? 'assignments'}
    classTopFor={readParam('agenda') === '1' ? fixtureClassTop : undefined}
    outsideClassesDemo={readParam('outside') === '1'}
    retakes={readParam('retake') !== null}
    resultsDemo={readParam('demo') === 'results'}
    results={(readParam('results') as ResultsLayout | null) ?? undefined}
  />
);
