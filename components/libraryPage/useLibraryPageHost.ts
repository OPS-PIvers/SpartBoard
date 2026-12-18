import { useState } from 'react';

export interface LibraryPageHost<C, S = never> {
  config: C;
  update: (updates: Partial<C>) => void;
  sources?: S;
}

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
