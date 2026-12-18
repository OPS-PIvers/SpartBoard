import { createContext } from 'react';

export interface LibraryGridLockState {
  locked: boolean;
  reason?: string;
  dragDisabled: boolean;
}

export const LibraryGridLockContext = createContext<LibraryGridLockState>({
  locked: false,
  dragDisabled: false,
});
