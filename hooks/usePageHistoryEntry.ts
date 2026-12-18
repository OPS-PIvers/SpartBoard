import { useEffect, useLayoutEffect, useRef } from 'react';

export const isPageItemEntry = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  (state as { libraryItem?: unknown }).libraryItem === true;

export const pushPageItemEntry = (): void => {
  const base = (window.history.state ?? {}) as Record<string, unknown>;
  window.history.pushState({ ...base, libraryItem: true }, '');
};

export function usePageHistoryEntry(
  active: boolean,
  onBrowserBack: () => Promise<boolean> | boolean
): void {
  const latest = useRef(onBrowserBack);
  useLayoutEffect(() => {
    latest.current = onBrowserBack;
  });
  const pushed = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!active) return;
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    } else if (!isPageItemEntry(window.history.state)) {
      pushPageItemEntry();
      pushed.current = true;
    }
    let mounted = true;
    const onPop = () => {
      if (!pushed.current || isPageItemEntry(window.history.state)) return;
      pushed.current = false;
      void Promise.resolve(latest.current()).then((closed) => {
        if (!closed && mounted) {
          pushPageItemEntry();
          pushed.current = true;
        }
      });
    };
    window.addEventListener('popstate', onPop);
    return () => {
      mounted = false;
      window.removeEventListener('popstate', onPop);
      if (!pushed.current) return;
      leaveTimer.current = setTimeout(() => {
        leaveTimer.current = null;
        if (pushed.current && isPageItemEntry(window.history.state)) {
          pushed.current = false;
          window.history.back();
        }
      }, 0);
    };
  }, [active]);
}
