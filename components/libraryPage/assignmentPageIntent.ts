// An assignment widget mounted on the Library page, asked to open one assignment's page.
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
  /** Open on Results instead of Students (P2: every class is closed). */
  results: boolean;
  /** The widget is showing the assignment's page. */
  onShown: () => void;
  /** The teacher left the page from inside the widget. */
  onLeft: () => void;
  /** The widget can't open this assignment's page. */
  onMissing: () => void;
}

export const AssignmentPageIntentContext =
  createContext<AssignmentPageIntent | null>(null);

/** Opens the Library page's assignment with the widget's own handler, then reports when the teacher leaves it. */
export function useAssignmentPageIntent<A extends { id: string }>({
  assignments,
  loading,
  open,
  onPage,
}: {
  assignments: readonly A[];
  loading: boolean;
  /** The widget's own way in; false means it couldn't open. */
  open: (assignment: A, results: boolean) => unknown;
  /** The widget shows an assignment's monitor or results now. */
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
