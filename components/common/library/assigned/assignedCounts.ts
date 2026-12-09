import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';

/** Asks the list to load a finished row's responses, which it skips until a class count shows. */
export const AssignedCountsRequest = createContext<
  ((id: string) => void) | null
>(null);

/** Ids whose counts something on screen asked for; they stay loaded once asked. */
export function useAskedCounts(): [ReadonlySet<string>, (id: string) => void] {
  const [asked, setAsked] = useState<ReadonlySet<string>>(() => new Set());
  const ask = useCallback(
    (id: string) =>
      setAsked((prev) => (prev.has(id) ? prev : new Set(prev).add(id))),
    []
  );
  return [asked, ask];
}

/** Loads the row's responses while its class counts are on screen. */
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
