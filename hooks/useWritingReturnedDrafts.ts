import { useEffect, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { WritingDraft } from '@/types';
import type { WritingDraftWithId } from '@/hooks/useWritingResults';

const MAX_RETURNED = 50;

export type WritingDraftScope = 'returned' | 'all' | null;

export function useWritingReturnedDrafts(
  sessionId: string,
  studentUid: string | null,
  scope: WritingDraftScope
): WritingDraftWithId[] {
  const [found, setFound] = useState<WritingDraftWithId[]>([]);
  const [refusedKey, setRefusedKey] = useState<string | null>(null);
  const askedKey = `${sessionId}/${studentUid ?? ''}/${scope ?? ''}`;
  const effective: WritingDraftScope =
    scope === 'all' && refusedKey === askedKey ? 'returned' : scope;
  const key = `${sessionId}/${studentUid ?? ''}/${effective ?? ''}`;
  const [previousKey, setPreviousKey] = useState(key);
  if (previousKey !== key) {
    setPreviousKey(key);
    setFound([]);
  }

  useEffect(() => {
    if (!studentUid || !effective) return undefined;
    const drafts = collection(
      db,
      'writing_assignment_sessions',
      sessionId,
      'responses',
      studentUid,
      'drafts'
    );
    return onSnapshot(
      effective === 'all'
        ? query(drafts, orderBy('number', 'desc'), limit(MAX_RETURNED))
        : query(
            drafts,
            where('returnedAt', '>', 0),
            orderBy('returnedAt', 'desc'),
            limit(MAX_RETURNED)
          ),
      (snap) =>
        setFound(
          snap.docs.map((d) => ({ ...(d.data() as WritingDraft), id: d.id }))
        ),
      () => {
        setFound([]);
        if (effective === 'all') setRefusedKey(askedKey);
      }
    );
  }, [sessionId, studentUid, effective, askedKey]);

  return found;
}
