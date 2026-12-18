import { useCallback, useRef, useState } from 'react';

export interface UseBusyIdSetResult {
  isBusy: (id: string) => boolean;
  run: <T>(id: string, op: () => Promise<T>) => Promise<T | undefined>;
}

export function useBusyIdSet(): UseBusyIdSetResult {
  const busyRef = useRef<Set<string>>(new Set());
  // eslint-disable-next-line react-hooks/refs -- initial snapshot only
  const [, forceSnapshot] = useState<ReadonlySet<string>>(busyRef.current);

  const commit = useCallback(() => {
    busyRef.current = new Set(busyRef.current);
    forceSnapshot(busyRef.current);
  }, []);

  const isBusy = useCallback((id: string) => busyRef.current.has(id), []);

  const run = useCallback(
    async <T>(id: string, op: () => Promise<T>): Promise<T | undefined> => {
      if (busyRef.current.has(id)) return undefined;
      busyRef.current.add(id);
      commit();
      try {
        return await op();
      } finally {
        busyRef.current.delete(id);
        commit();
      }
    },
    [commit]
  );

  return { isBusy, run };
}
