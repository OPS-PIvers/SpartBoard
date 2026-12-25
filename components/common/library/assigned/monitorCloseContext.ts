import { createContext } from 'react';

export const MonitorCloseContext = createContext<{
  close: (classKey: string) => void;
  onlyClass: boolean;
} | null>(null);
