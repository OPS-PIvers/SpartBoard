import { serverTimestamp, updateDoc } from 'firebase/firestore';
import { isConfigured } from '@/config/firebase';
import type { GuidedLearningSet } from '@/types';
import type { GuidedLearningSaveGuard } from '@/components/widgets/GuidedLearning/utils/saveConflict';
import { rebindSteps, type TourAnchorQueueItem } from './anchorQueue';
import { reboundAnchorRef } from './anchorQueueRegistry';
import { queueRef, removeQueueOccurrences } from './anchorQueueStore';

export interface RebindDeps {
  load: (setId: string) => Promise<GuidedLearningSet | null>;
  save: (
    set: GuidedLearningSet,
    guard: GuidedLearningSaveGuard
  ) => Promise<void>;
}

export async function rebindQueueItem(
  item: TourAnchorQueueItem,
  { load, save }: RebindDeps
): Promise<number> {
  const anchorRef = reboundAnchorRef(item);
  if (!anchorRef) throw new Error('Anchor is not in this build');
  const bySet = new Map<string, Set<string>>();
  for (const o of item.occurrences) {
    const ids = bySet.get(o.setId) ?? new Set<string>();
    ids.add(o.stepId);
    bySet.set(o.setId, ids);
  }
  let count = 0;
  for (const [setId, stepIds] of bySet) {
    const set = await load(setId);
    if (!set) continue;
    const next = rebindSteps(set, item.fingerprint, stepIds, anchorRef);
    if (next.count === 0) continue;
    await save(
      { ...next.set, updatedAt: Math.max(Date.now(), set.updatedAt + 1) },
      { expectedUpdatedAt: set.updatedAt }
    );
    count += next.count;
  }
  if (count === 0) {
    await removeQueueOccurrences(
      item.occurrences.map((o) => ({ ...o, fingerprint: item.fingerprint }))
    );
    return 0;
  }
  if (isConfigured) {
    await updateDoc(queueRef(item.fingerprint), {
      status: 'rebound',
      reboundAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  return count;
}
