import { useEffect, useState } from 'react';
import type { GradebookTargetTag } from '@/utils/gradebook/gradebookCore';
import { loadColumnTargets } from './useGradebookColumnWrites';

/** The standards already tagged on a session's column: null while loading, empty when untagged or unreadable. */
export function useSavedStandards(
  sessionId: string | null
): GradebookTargetTag[] | null {
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    targets: GradebookTargetTag[];
  } | null>(null);
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void loadColumnTargets(sessionId).then((targets) => {
      if (!cancelled) setLoaded({ sessionId, targets: targets ?? [] });
    });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);
  if (!sessionId) return [];
  return loaded?.sessionId === sessionId ? loaded.targets : null;
}
