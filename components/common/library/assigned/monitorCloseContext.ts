import { createContext } from 'react';

export const MonitorCloseContext = createContext<{
  close: (classKey: string) => void;
} | null>(null);
