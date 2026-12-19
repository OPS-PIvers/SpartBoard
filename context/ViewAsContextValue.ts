import { createContext } from 'react';

export interface ViewAsContextValue {
  sid: string;
  targetUid: string;
  targetEmail: string;
  adminTarget: boolean;
  expiresAt: number;
  readOnly: boolean;
  canUnlock: boolean;
  renew: () => Promise<void>;
  unlock: (reason: string) => Promise<void>;
  end: () => Promise<void>;
}

export const ViewAsContext = createContext<ViewAsContextValue | null>(null);
