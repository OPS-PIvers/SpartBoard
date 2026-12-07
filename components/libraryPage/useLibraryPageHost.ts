import { useState } from 'react';

/** A widget's library manager mounted on the Library page instead of on a board. */
export interface LibraryPageHost<C, S = never> {
  config: C;
  update: (updates: Partial<C>) => void;
  /** Fixture data in place of the live hooks, for the dev page. */
  sources?: S;
}

/** Local config for a manager on the Library page; nothing is written to a board. */
export function useLibraryPageHost<C extends object, S = never>(
  initial: C,
  sources?: S
): LibraryPageHost<C, S> {
  const [config, setConfig] = useState<C>(initial);
  return {
    config,
    update: (updates) => setConfig((prev) => ({ ...prev, ...updates })),
    sources,
  };
}
