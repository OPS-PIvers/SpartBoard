import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import { deriveUnreadCount, parseActivity } from '@/utils/plcActivity';
import type { PlcActivityEvent } from '@/types';

const PLCS_COLLECTION = 'plcs';
const ACTIVITY_SUBCOLLECTION = 'activity';
const USERS_COLLECTION = 'users';
const PLC_STATE_SUBCOLLECTION = 'plc_state';

const ACTIVITY_PAGE_SIZE = 50;

const EMPTY_ACTIVITY: PlcActivityEvent[] = [];

export interface UsePlcUnreadOptions {
  activity?: readonly PlcActivityEvent[];
  enabled?: boolean;
}

export interface UsePlcUnreadResult {
  lastSeenAt: number | null;
  unreadCount: number;
  markSeen: () => Promise<void>;
  loading: boolean;
}

function useLastSeenCursor(
  plcId: string | null,
  enabled: boolean
): { lastSeenAt: number | null; loading: boolean } {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const willSubscribe = enabled && !!plcId && !!uid && !isAuthBypass;
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(willSubscribe);

  const key = `${plcId ?? ''}:${uid ?? ''}:${enabled}`;
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setLastSeenAt(null);
    setLoading(willSubscribe);
  }

  useEffect(() => {
    if (!willSubscribe || !plcId || !uid) return;
    const ref = doc(db, USERS_COLLECTION, uid, PLC_STATE_SUBCOLLECTION, plcId);
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const data = snap.data();
        setLastSeenAt(
          data && data.lastSeenAt !== undefined
            ? tsToMillis(data.lastSeenAt)
            : null
        );
        setLoading(false);
      },
      (err) => {
        logError('usePlcUnread.cursor', err, { plcId });
        setLastSeenAt(null);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [plcId, uid, willSubscribe]);

  return { lastSeenAt, loading };
}

function useStandaloneActivity(
  plcId: string | null,
  enabled: boolean
): PlcActivityEvent[] {
  const { user } = useAuth();
  const [activity, setActivity] = useState<PlcActivityEvent[]>(EMPTY_ACTIVITY);

  const key = `${plcId ?? ''}:${enabled}`;
  const [prevKey, setPrevKey] = useState(key);
  if (key !== prevKey) {
    setPrevKey(key);
    setActivity(EMPTY_ACTIVITY);
  }

  useEffect(() => {
    if (!enabled || !plcId || !user || isAuthBypass) return;
    const ref = collection(db, PLCS_COLLECTION, plcId, ACTIVITY_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(ref, orderBy('createdAt', 'desc'), limit(ACTIVITY_PAGE_SIZE)),
      (snap) => {
        const list: PlcActivityEvent[] = [];
        snap.forEach((d) => {
          const parsed = parseActivity(d.id, d.data());
          if (parsed) list.push(parsed);
        });
        setActivity(list);
      },
      (err) => {
        logError('usePlcUnread.activity', err, { plcId });
        setActivity(EMPTY_ACTIVITY);
      }
    );
    return () => unsub();
  }, [plcId, enabled, user]);

  return activity;
}

export function usePlcUnread(
  plcId: string | null,
  options: UsePlcUnreadOptions = {}
): UsePlcUnreadResult {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const enabled = options.enabled !== false;
  const suppliedActivity = options.activity;
  const ownsActivityListener = suppliedActivity === undefined;
  const standaloneActivity = useStandaloneActivity(
    plcId,
    enabled && ownsActivityListener
  );
  const activity = suppliedActivity ?? standaloneActivity;

  const { lastSeenAt, loading } = useLastSeenCursor(plcId, enabled);

  const unreadCount = useMemo(
    () => deriveUnreadCount(activity, lastSeenAt, uid),
    [activity, lastSeenAt, uid]
  );

  const markSeen = useCallback(async (): Promise<void> => {
    if (!plcId || !uid || isAuthBypass) return;
    const ref = doc(db, USERS_COLLECTION, uid, PLC_STATE_SUBCOLLECTION, plcId);
    await setDoc(ref, { lastSeenAt: serverTimestamp() });
  }, [plcId, uid]);

  return useMemo(
    () => ({ lastSeenAt, unreadCount, markSeen, loading }),
    [lastSeenAt, unreadCount, markSeen, loading]
  );
}
