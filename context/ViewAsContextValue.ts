import { createContext } from 'react';
import type { StartViewAsSessionResponse } from '@/types/viewAs';

export interface ViewAsContextValue extends Pick<
  StartViewAsSessionResponse,
  'sid' | 'targetUid' | 'targetEmail' | 'adminTarget' | 'expiresAt'
> {
  readOnly: boolean;
  canUnlock: boolean;
  renew: () => Promise<void>;
  unlock: (reason: string) => Promise<void>;
  end: () => Promise<void>;
}

export const ViewAsContext = createContext<ViewAsContextValue | null>(null);
