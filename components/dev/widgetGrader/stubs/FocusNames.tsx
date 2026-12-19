import React from 'react';
import { FocusFixtureNamesContext } from '@/components/widgets/Focus/fixtureNames';
import { FOCUS_FIXTURE_NAMES } from '../fixtures/focus';

export const FocusNames: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <FocusFixtureNamesContext.Provider value={FOCUS_FIXTURE_NAMES}>
    {children}
  </FocusFixtureNamesContext.Provider>
);
