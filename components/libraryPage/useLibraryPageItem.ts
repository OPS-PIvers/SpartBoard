import { useCallback, useEffect, useState } from 'react';
import {
  isPageItemEntry as isItemEntry,
  openPageLeaveCheck,
  pushPageItemEntry,
} from '@/hooks/usePageHistoryEntry';

export function useLibraryPageItem<T>(): [T | null, (next: T | null) => void] {
  const [item, setItem] = useState<T | null>(null);
  const isOpen = item !== null;
  useEffect(() => {
    if (!isOpen) return;
    let asking = false;
    const onPop = () => {
      if (asking || isItemEntry(window.history.state)) return;
      const mayLeave = openPageLeaveCheck();
      if (!mayLeave) {
        setItem(null);
        return;
      }
      asking = true;
      void Promise.resolve(mayLeave()).then((left) => {
        asking = false;
        if (left) setItem(null);
        else if (!isItemEntry(window.history.state)) pushPageItemEntry();
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isOpen]);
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
