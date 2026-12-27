import { useEffect, useEffectEvent, useRef } from 'react';
import {
  syncPublishedResponses,
  type PublishedScoreSource,
} from '@/hooks/quizAssignments/publishedScoreSync';
import { logError } from '@/utils/logError';
import { stableStringify } from '@/utils/stableStringify';

interface PendingScores<T> {
  load: (() => Promise<PublishedScoreSource<T> | null>) | null;
  seen: Map<string, string>;
  changed: Set<string>;
}

async function flush<T extends object>(
  assignmentId: string,
  { load, changed }: PendingScores<T>
): Promise<void> {
  if (!load || changed.size === 0) return;
  try {
    const source = await load();
    if (source)
      await syncPublishedResponses(assignmentId, source, [...changed]);
  } catch (err) {
    logError('useFlushPublishedScores', err, { assignmentId });
  }
}

export function useFlushPublishedScores<T extends object>(opts: {
  assignmentId: string | undefined;
  responses: readonly (T & { _responseKey?: string })[];
  loadSource: () => Promise<PublishedScoreSource<T> | null>;
}): void {
  const { assignmentId, responses } = opts;
  const pending = useRef<PendingScores<T> | null>(null);
  const latestLoad = useEffectEvent(() => opts.loadSource);

  useEffect(() => {
    if (!assignmentId) return;
    const scores: PendingScores<T> = {
      load: null,
      seen: new Map(),
      changed: new Set(),
    };
    pending.current = scores;
    return () => {
      void flush(assignmentId, scores);
    };
  }, [assignmentId]);

  useEffect(() => {
    const scores = pending.current;
    if (!assignmentId || !scores) return;
    scores.load = latestLoad();
    for (const { _responseKey: key, ...data } of responses) {
      if (!key) continue;
      const signature = stableStringify(data);
      const before = scores.seen.get(key);
      if (before !== undefined && before !== signature) scores.changed.add(key);
      scores.seen.set(key, signature);
    }
  }, [assignmentId, responses]);
}
