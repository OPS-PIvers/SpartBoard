import { use, useEffect, useEffectEvent, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { useAuth } from '@/context/useAuth';
import { BoardLinkedShareContext } from '@/context/boardLinkedShare';
import { logError } from '@/utils/logError';
import {
  boardItemPickKey,
  resetBoardItemPickSeeds,
  watchBoardItemPick,
} from '@/utils/boardItemPicks';
import {
  publishSharedBoardItem,
  sharedBoardItemDocId,
  sharedBoardItemRef,
  type SharedBoardItemDoc,
  type SharedBoardItemKind,
  type SharedBoardPublishResult,
} from '@/utils/sharedBoardItems';

export type SharedBoardItemStatus = 'off' | 'pending' | 'foreign' | 'none';

export interface SharedBoardItemState<T> {
  status: SharedBoardItemStatus;
  item: SharedBoardItemDoc<T> | null;
}

const OFF = { status: 'off', item: null } as const;

function useOwnBoardShareId(): string | null {
  return use(BoardLinkedShareContext) ?? null;
}

export function useSharedBoardItem<T>(
  kind: SharedBoardItemKind,
  ownerUid: string | null | undefined,
  itemId: string | null | undefined
): SharedBoardItemState<T> {
  const { user } = useAuth();
  const shareId = useOwnBoardShareId();
  const uid = user?.uid ?? null;
  const key =
    shareId && itemId && ownerUid && uid && ownerUid !== uid
      ? `${shareId}/${sharedBoardItemDocId(kind, ownerUid, itemId)}`
      : null;

  const [snapshot, setSnapshot] = useState<{
    key: string;
    item: SharedBoardItemDoc<T> | null;
  } | null>(null);

  useEffect(() => {
    if (!key || !shareId || !ownerUid || !itemId) return undefined;
    return onSnapshot(
      sharedBoardItemRef(shareId, kind, ownerUid, itemId),
      (snap) => {
        setSnapshot({
          key,
          item: snap.exists() ? (snap.data() as SharedBoardItemDoc<T>) : null,
        });
      },
      (err) => {
        if ((err as { code?: string }).code !== 'permission-denied') {
          logError('useSharedBoardItem', err, { kind, itemId });
        }
        setSnapshot({ key, item: null });
      }
    );
  }, [key, shareId, kind, ownerUid, itemId]);

  if (!key) return OFF;
  if (!snapshot || snapshot.key !== key)
    return { status: 'pending', item: null };
  const item = snapshot.item;
  return item && item.ownerUid === ownerUid && item.kind === kind
    ? { status: 'foreign', item }
    : { status: 'none', item: null };
}

const published = new Map<
  string,
  { version: string; result: Promise<SharedBoardPublishResult | null> }
>();

export interface SharedBoardItemPublish<T> {
  kind: SharedBoardItemKind;
  itemId: string | null | undefined;
  title: string;
  version: string | null | undefined;
  build: () => Promise<T>;
  stampedOwnerUid: string | null | undefined;
  stampOwner: (uid: string) => void;
}

export function useSharedBoardItemPublisher<T>({
  kind,
  itemId,
  title,
  version,
  build,
  stampedOwnerUid,
  stampOwner,
}: SharedBoardItemPublish<T>): void {
  const { user, canAccessFeature } = useAuth();
  const legacySeed = !canAccessFeature('share-content-safeguards');
  const shareId = useOwnBoardShareId();
  const uid = user?.uid ?? null;
  const enabled = !!shareId && !!uid && !!itemId && !!version;
  const key =
    enabled && uid && itemId
      ? `${shareId}/${sharedBoardItemDocId(kind, uid, itemId)}`
      : null;
  const needsStamp = enabled && !!uid && stampedOwnerUid !== uid;
  const [publishableKey, setPublishableKey] = useState<string | null>(null);
  const [unpickedKey, setUnpickedKey] = useState<string | null>(null);
  const [pickArrivals, setPickArrivals] = useState(0);

  const publish = useEffectEvent(
    (target: string, ownerUid: string, id: string, ver: string) =>
      publishSharedBoardItem(
        target,
        { kind, itemId: id, ownerUid, title, version: ver },
        build,
        legacySeed
      )
  );
  const stamp = useEffectEvent((ownerUid: string) => stampOwner(ownerUid));

  useEffect(() => {
    if (needsStamp && uid && key && publishableKey === key) stamp(uid);
  }, [needsStamp, uid, key, publishableKey]);

  useEffect(() => {
    if (!key || !shareId || !uid || !itemId || !version) return;
    const allow = (r: SharedBoardPublishResult | null) => {
      if (r === 'written' || r === 'current') setPublishableKey(key);
      setUnpickedKey(r === 'unpicked' ? key : null);
    };
    const inFlight = published.get(key);
    if (inFlight?.version === version) {
      void inFlight.result.then(allow);
      return;
    }
    const result = publish(shareId, uid, itemId, version).catch(
      (err: unknown) => {
        logError('useSharedBoardItemPublisher', err, { kind, itemId });
        return null;
      }
    );
    published.set(key, { version, result });
    void result.then(allow).finally(() => {
      if (published.get(key)?.result === result) published.delete(key);
    });
  }, [key, shareId, uid, kind, itemId, version, pickArrivals]);

  useEffect(() => {
    if (!key || unpickedKey !== key || !shareId || !uid || !itemId)
      return undefined;
    return watchBoardItemPick(
      uid,
      shareId,
      boardItemPickKey(kind, itemId),
      () => setPickArrivals((n) => n + 1)
    );
  }, [key, unpickedKey, shareId, uid, kind, itemId]);
}

export function resetSharedBoardItemPublishes(): void {
  published.clear();
  resetBoardItemPickSeeds();
}
