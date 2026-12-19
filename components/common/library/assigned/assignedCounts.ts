import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

export const AssignedCountsRequest = createContext<
  ((id: string) => void) | null
>(null);

export function useAskedCounts(): [ReadonlySet<string>, (id: string) => void] {
  const [asked, setAsked] = useState<ReadonlySet<string>>(() => new Set());
  const ask = useCallback(
    (id: string) =>
      setAsked((prev) => (prev.has(id) ? prev : new Set(prev).add(id))),
    []
  );
  return [asked, ask];
}

export function useCountsWhenShown(
  id: string,
  shown: boolean,
  known: boolean
): void {
  const request = useContext(AssignedCountsRequest);
  useEffect(() => {
    if (shown && !known) request?.(id);
  }, [id, shown, known, request]);
}
