import { useSyncExternalStore } from 'react';

const settledUids = new Set<string>();
const listeners = new Set<() => void>();

export const settleStarterBoard = (uid: string): void => {
  if (settledUids.has(uid)) return;
  settledUids.add(uid);
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useStarterBoardSettled = (uid: string | undefined): boolean =>
  useSyncExternalStore(subscribe, () =>
    uid === undefined ? false : settledUids.has(uid)
  );

export const resetStarterBoardSettledForTests = (): void => {
  settledUids.clear();
};
