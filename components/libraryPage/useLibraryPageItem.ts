import { useCallback, useEffect, useState } from 'react';

const isItemEntry = (state: unknown): boolean =>
  typeof state === 'object' &&
  state !== null &&
  (state as { libraryItem?: unknown }).libraryItem === true;

/** The item open as a page in a Library section; browser back returns to the list. */
export function useLibraryPageItem<T>(): [T | null, (next: T | null) => void] {
  const [item, setItem] = useState<T | null>(null);
  useEffect(() => {
    const onPop = () => {
      if (!isItemEntry(window.history.state)) setItem(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const set = useCallback((next: T | null) => {
    if (next === null) {
      if (isItemEntry(window.history.state)) window.history.back();
      setItem(null);
      return;
    }
    if (!isItemEntry(window.history.state)) {
      const base = (window.history.state ?? {}) as Record<string, unknown>;
      window.history.pushState({ ...base, libraryItem: true }, '');
    }
    setItem(next);
  }, []);
  return [item, set];
}
