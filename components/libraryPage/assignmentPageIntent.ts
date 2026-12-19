import {
  createContext,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';

export interface AssignmentPageIntent {
  assignmentId: string;
  results: boolean;
  onShown: () => void;
  onLeft: () => void;
  onMissing: () => void;
}

export const AssignmentPageIntentContext =
  createContext<AssignmentPageIntent | null>(null);

export function useAssignmentPageIntent<A extends { id: string }>({
  assignments,
  loading,
  open,
  onPage,
}: {
  assignments: readonly A[];
  loading: boolean;
  open: (assignment: A, results: boolean) => unknown;
  onPage: boolean;
}): void {
  const intent = use(AssignmentPageIntentContext);
  const started = useRef(false);
  const [shown, setShown] = useState(false);
  if (intent && onPage && !shown) setShown(true);
  const openNow = useEffectEvent(open);
  useEffect(() => {
    if (!intent || started.current || loading) return;
    started.current = true;
    const found = assignments.find((a) => a.id === intent.assignmentId);
    if (!found) {
      intent.onMissing();
      return;
    }
    void Promise.resolve(openNow(found, intent.results)).then(
      (ok) => {
        if (ok === false) intent.onMissing();
      },
      () => intent.onMissing()
    );
  }, [intent, loading, assignments]);
  useEffect(() => {
    if (!intent || !shown) return;
    if (onPage) intent.onShown();
    else intent.onLeft();
  }, [intent, shown, onPage]);
}
