import { useCallback, useEffect, useState } from 'react';
import {
  isPageItemEntry as isItemEntry,
  pushPageItemEntry,
} from '@/hooks/usePageHistoryEntry';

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
    if (!isItemEntry(window.history.state)) pushPageItemEntry();
    setItem(next);
  }, []);
  return [item, set];
}
