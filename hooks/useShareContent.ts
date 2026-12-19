import { useContext, useEffect, useState } from 'react';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import type { SubShareContentKind, SubstituteShareRoster } from '@/types';

export type ShareContentStatus = 'off' | 'loading' | 'ready' | 'missing';

export interface ShareContentState<T> {
  status: ShareContentStatus;
  payload: T | null;
}

const OFF = { status: 'off', payload: null } as const;

export function useInSubShare(): boolean {
  return useContext(SubShareContentContext) !== null;
}

const NO_ROSTERS: SubstituteShareRoster[] = [];

export function useSubShareRosters(): SubstituteShareRoster[] {
  return useContext(SubShareContentContext)?.rosters ?? NO_ROSTERS;
}

export function useShareContent<T>(
  kind: SubShareContentKind,
  itemId: string | null | undefined
): ShareContentState<T> {
  const share = useContext(SubShareContentContext);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    payload: T | null;
  } | null>(null);

  const key =
    share && itemId
      ? `${share.shareId}::${share.version}::${kind}::${itemId}`
      : '';

  useEffect(() => {
    if (!share || !itemId) return;
    let cancelled = false;
    void share.load(kind, itemId).then((payload) => {
      if (!cancelled) setSnapshot({ key, payload: (payload as T) ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [share, kind, itemId, key]);

  if (!share || !itemId) return OFF;
  if (!snapshot || snapshot.key !== key) {
    return { status: 'loading', payload: null };
  }
  return snapshot.payload === null
    ? { status: 'missing', payload: null }
    : { status: 'ready', payload: snapshot.payload };
}

export type ShareKeyStatus = ShareContentStatus | 'denied';

export interface ShareKeyState<T> {
  status: ShareKeyStatus;
  payload: T | null;
}

export function useShareKey<T>(
  kind: SubShareContentKind,
  itemId: string | null | undefined
): ShareKeyState<T> {
  const share = useContext(SubShareContentContext);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    payload: T | null;
    denied: boolean;
  } | null>(null);

  const key =
    share && itemId
      ? `${share.shareId}::${share.version}::${kind}::${itemId}`
      : '';

  useEffect(() => {
    if (!share || !itemId) return;
    let cancelled = false;
    void share.loadKey(kind, itemId).then((result) => {
      if (cancelled) return;
      setSnapshot({
        key,
        payload: (result.payload as T) ?? null,
        denied: result.denied,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [share, kind, itemId, key]);

  if (!share || !itemId) return OFF;
  if (!snapshot || snapshot.key !== key) {
    return { status: 'loading', payload: null };
  }
  if (snapshot.denied) return { status: 'denied', payload: null };
  return snapshot.payload === null
    ? { status: 'missing', payload: null }
    : { status: 'ready', payload: snapshot.payload };
}
