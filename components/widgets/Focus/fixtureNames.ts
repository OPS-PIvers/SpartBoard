import { createContext } from 'react';

export const FocusFixtureNamesContext = createContext<Record<
  string,
  string
> | null>(null);
