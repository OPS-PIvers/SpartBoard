import { useEffect, useState } from 'react';
import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';
import { loadColumnTargets } from './useGradebookColumnWrites';

/** The standards already tagged on a session's column: null while loading, then the tags, or null tags when the read failed. */
export function useSavedStandards(
  sessionId: string | null
): { targets: GradebookTargetTag[] | null } | null {
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    targets: GradebookTargetTag[] | null;
  } | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void loadColumnTargets(sessionId).then((targets) => {
      if (!cancelled) setLoaded({ sessionId, targets });
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);
  if (!sessionId) return { targets: [] };
  return loaded?.sessionId === sessionId ? { targets: loaded.targets } : null;
}
