import { useEffect, useRef } from 'react';

interface UseFocusLossPollArgs {
  enabled: boolean;
  intervalMs?: number;
  onFocusLoss: () => void;
}

export function useFocusLossPoll({
  enabled,
  intervalMs = 250,
  onFocusLoss,
}: UseFocusLossPollArgs): void {
  const onFocusLossRef = useRef<() => void>(onFocusLoss);
  // eslint-disable-next-line react-hooks/refs
  onFocusLossRef.current = onFocusLoss;

  const prevHadFocusRef = useRef<boolean>(true);
  const seededRef = useRef<boolean>(false);

  useEffect(() => {
    if (enabled === false) return undefined;
    if (typeof document === 'undefined') return undefined;

    if (!seededRef.current) {
      seededRef.current = true;
      prevHadFocusRef.current = document.hasFocus();
    }

    const id = window.setInterval(() => {
      const nowHasFocus = document.hasFocus();
      if (prevHadFocusRef.current && !nowHasFocus) {
        onFocusLossRef.current();
      }
      prevHadFocusRef.current = nowHasFocus;
    }, intervalMs);

    return () => {
      window.clearInterval(id);
    };
  }, [enabled, intervalMs]);
}
