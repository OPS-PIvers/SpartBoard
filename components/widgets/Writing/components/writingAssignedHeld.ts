import { useContext, useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { usePageVisible } from '@/hooks/usePageVisible';
import type { WritingAssignmentRecord } from '@/types';
import { heldStudents, type SubmittedTimes } from '@/utils/assignedStatus';
import { logError } from '@/utils/logError';
import { WritingAssignedFixture } from './writingAssignedFixture';

const RECHECK_MS = 60_000;

export function useHeldTurnedIn(
  records: readonly WritingAssignmentRecord[],
  nowMs: number
): ReadonlyMap<string, SubmittedTimes> {
  const fixture = useContext(WritingAssignedFixture);
  const visible = usePageVisible();
  const currentKey = fixture
    ? ''
    : records
        .flatMap((r) =>
          heldStudents(r.passHold, nowMs).map((s) => `${r.id}/${s.uid}`)
        )
        .sort()
        .join('|');
  const currentTick = Math.floor(nowMs / RECHECK_MS);
  const [{ key, tick }, setChecked] = useState(() => ({
    key: visible ? currentKey : '',
    tick: currentTick,
  }));
  if (visible && (key !== currentKey || tick !== currentTick))
    setChecked({ key: currentKey, tick: currentTick });
  const [byId, setById] = useState<ReadonlyMap<string, SubmittedTimes>>(
    () => new Map()
  );
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    void Promise.allSettled(
      key.split('|').map(async (pair) => {
        const [id, uid] = pair.split('/');
        const snap = await getDoc(
          doc(db, 'writing_assignment_sessions', id, 'responses', uid)
        );
        return { id, uid, data: snap.data() };
      })
    ).then((results) => {
      if (cancelled) return;
      const next = new Map<string, Map<string, number | null>>();
      for (const result of results) {
        if (result.status === 'rejected') {
          logError('WritingAssignedTab.held', result.reason);
          continue;
        }
        const { id, uid, data } = result.value;
        if (data?.status !== 'turned-in') continue;
        const times = next.get(id) ?? new Map<string, number | null>();
        times.set(uid, (data.turnedInAt as number | undefined) ?? null);
        next.set(id, times);
      }
      setById(next);
    });
    return () => {
      cancelled = true;
    };
  }, [key, tick]);
  return byId;
}
