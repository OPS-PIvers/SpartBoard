import { useCallback, useRef } from 'react';

/** Wraps a bulk-publish dialog setter so the opener learns whether it was confirmed. */
export const useBulkPublishRequest = <T>(
  setTargets: (list: T[] | null) => void
) => {
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);
  const request = useCallback(
    (list: T[]) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setTargets(list);
      }),
    [setTargets]
  );
  const settle = useCallback(
    (confirmed: boolean) => {
      resolver.current?.(confirmed);
      resolver.current = null;
      setTargets(null);
    },
    [setTargets]
  );
  return { request, settle };
};
