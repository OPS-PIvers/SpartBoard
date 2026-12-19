import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { SharedCollection } from '@/types';
import type { SubsDeepLink } from './subsDeepLink';
import { pickLandingBoard } from './subShareNav';

export type SubShareTarget =
  | { status: 'loading' }
  | {
      status: 'collection-board';
      shareId: string;
      boardId: string;
      buildingId: string;
    }
  | { status: 'board'; shareId: string; buildingId: string }
  | { status: 'error'; message: string };

const NOT_FOUND =
  'That link does not point to a share we can find. It may have been ended.';
const EXPIRED = 'This share has expired.';

function resolveCollection(
  share: SharedCollection,
  shareId: string,
  boardId: string | undefined
): ResolvedTarget {
  if (!share.expiresAt || share.expiresAt <= Date.now()) {
    return { status: 'error', message: EXPIRED };
  }
  if (!share.buildingId) {
    return { status: 'error', message: NOT_FOUND };
  }
  if (boardId && !(share.boardIds ?? []).includes(boardId)) {
    return {
      status: 'error',
      message: 'That board is not part of this share any more.',
    };
  }
  const landing =
    boardId ??
    pickLandingBoard(
      Array.isArray(share.boardIds) ? share.boardIds : [],
      share.defaultBoardId
    );
  if (!landing) {
    return {
      status: 'error',
      message: 'This share has no boards left in it.',
    };
  }
  return {
    status: 'collection-board',
    shareId,
    boardId: landing,
    buildingId: share.buildingId,
  };
}

async function notOpenYetMessage(shareId: string): Promise<string | null> {
  const snap = await getDocs(
    query(
      collection(db, 'shared_collections'),
      where('intendedMode', '==', 'substitute'),
      where(documentId(), '==', shareId)
    )
  );
  const from = (snap.docs[0]?.data() as SharedCollection | undefined)
    ?.availableFrom;
  if (typeof from !== 'number' || from <= Date.now()) return null;
  const day = new Date(from).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
  return `This share opens on ${day}.`;
}

type ResolvedTarget = Exclude<SubShareTarget, { status: 'loading' }>;

interface TargetSnapshot {
  key: string;
  target: ResolvedTarget;
}

export function useSubShareTarget(link: SubsDeepLink | null): SubShareTarget {
  const [snapshot, setSnapshot] = useState<TargetSnapshot | null>(null);
  const shareId = link?.shareId ?? null;
  const boardId = link?.boardId;
  const key = shareId ? `${shareId}::${boardId ?? ''}` : '';

  useEffect(() => {
    if (!shareId) return;
    let cancelled = false;
    const requestKey = `${shareId}::${boardId ?? ''}`;
    const setTarget = (target: ResolvedTarget) =>
      setSnapshot({ key: requestKey, target });

    void (async () => {
      try {
        const collSnap = await getDoc(doc(db, 'shared_collections', shareId));
        if (cancelled) return;
        if (collSnap.exists()) {
          const share = collSnap.data() as SharedCollection;
          if (share.intendedMode !== 'substitute') {
            setTarget({
              status: 'error',
              message: 'That link is not a sub share.',
            });
            return;
          }
          setTarget(resolveCollection(share, shareId, boardId));
          return;
        }

        const boardSnap = await getDoc(doc(db, 'shared_boards', shareId));
        if (cancelled) return;
        const legacy = boardSnap.exists()
          ? (boardSnap.data() as {
              intendedMode?: string;
              expiresAt?: number;
              buildingId?: string;
            })
          : null;
        if (!legacy || legacy.intendedMode !== 'substitute') {
          setTarget({ status: 'error', message: NOT_FOUND });
          return;
        }
        if (!legacy.expiresAt || legacy.expiresAt <= Date.now()) {
          setTarget({ status: 'error', message: EXPIRED });
          return;
        }
        if (!legacy.buildingId) {
          setTarget({ status: 'error', message: NOT_FOUND });
          return;
        }
        setTarget({
          status: 'board',
          shareId,
          buildingId: legacy.buildingId,
        });
      } catch (err) {
        if (cancelled) return;
        const notOpen = await notOpenYetMessage(shareId).catch(() => null);
        if (cancelled) return;
        if (notOpen) {
          setTarget({ status: 'error', message: notOpen });
          return;
        }
        logError('useSubShareTarget', err, { shareId });
        setTarget({ status: 'error', message: NOT_FOUND });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [shareId, boardId]);

  if (!snapshot || snapshot.key !== key) return { status: 'loading' };
  return snapshot.target;
}
