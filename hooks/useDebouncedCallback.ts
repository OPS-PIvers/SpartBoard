import { useCallback, useEffect, useMemo, useRef } from 'react';
import { logError } from '@/utils/logError';

export function useDebouncedCallback<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  delayMs: number
): (...args: TArgs) => void {
  const fnRef = useRef<typeof fn | null>(null);
  // eslint-disable-next-line react-hooks/refs
  fnRef.current = fn;

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingArgsRef = useRef<TArgs | null>(null);

  const invoke = useCallback((args: TArgs) => {
    const current = fnRef.current;
    if (!current) return;
    try {
      const result: unknown = current(...args);
      if (result instanceof Promise) {
        result.catch((err: unknown) => logError('useDebouncedCallback', err));
      }
    } catch (err) {
      logError('useDebouncedCallback', err);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      const args = pendingArgsRef.current;
      pendingArgsRef.current = null;
      if (args) invoke(args);
    };
  }, [invoke]);

  return useMemo(
    () =>
      (...args: TArgs) => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        pendingArgsRef.current = args;
        timeoutRef.current = setTimeout(() => {
          timeoutRef.current = null;
          pendingArgsRef.current = null;
          invoke(args);
        }, delayMs);
      },
    [delayMs, invoke]
  );
}
