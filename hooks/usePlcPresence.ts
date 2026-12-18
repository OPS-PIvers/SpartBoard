import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { logError } from '@/utils/logError';
import { tsToMillis } from '@/utils/plc';
import type { PlcPresence } from '@/types';
import {
  isPlcRouteSection,
  resolvePlcSection,
  type PlcSectionId,
} from '@/components/plc/sections';
import type { PlcPresenceEntry } from '@/context/usePlcContext';

const PLCS_COLLECTION = 'plcs';
const PRESENCE_SUBCOLLECTION = 'presence';

export const PRESENCE_FRESH_WINDOW_MS = 90_000;

function narrowSection(section: string): PlcSectionId {
  return isPlcRouteSection(section) ? resolvePlcSection(section) : 'home';
}

export function parsePresence(
  id: string,
  data: Record<string, unknown>
): PlcPresenceEntry | null {
  if (
    typeof data.uid !== 'string' ||
    typeof data.displayName !== 'string' ||
    typeof data.section !== 'string'
  ) {
    return null;
  }
  return {
    uid: id,
    displayName: data.displayName,
    section: narrowSection(data.section),
    lastActiveAt: tsToMillis(data.lastActiveAt),
  };
}

export function filterWhoIsHere(
  entries: readonly PlcPresenceEntry[],
  now: number = Date.now()
): PlcPresenceEntry[] {
  return entries.filter(
    (e) => now - e.lastActiveAt <= PRESENCE_FRESH_WINDOW_MS
  );
}

export type { PlcPresenceEntry };

interface UseStandalonePresenceResult {
  presence: PlcPresenceEntry[];
  loading: boolean;
  error: Error | null;
}

export function usePlcStandalonePresence(
  plcId: string | null
): UseStandalonePresenceResult {
  const { user } = useAuth();
  const [presence, setPresence] = useState<PlcPresenceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const [prevPlcId, setPrevPlcId] = useState(plcId);
  if (plcId !== prevPlcId) {
    setPrevPlcId(plcId);
    setPresence([]);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!plcId || !user || isAuthBypass) {
      const t = setTimeout(() => {
        setPresence([]);
        setLoading(false);
      }, 0);
      return () => clearTimeout(t);
    }
    const ref = collection(db, PLCS_COLLECTION, plcId, PRESENCE_SUBCOLLECTION);
    const unsub = onSnapshot(
      query(ref, orderBy('lastActiveAt', 'desc')),
      (snap) => {
        const list: PlcPresenceEntry[] = [];
        snap.forEach((d) => {
          const parsed = parsePresence(
            d.id,
            d.data({ serverTimestamps: 'estimate' })
          );
          if (parsed) list.push(parsed);
        });
        setPresence(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        logError('usePlcStandalonePresence.snapshot', err, { plcId });
        setLoading(false);
        setError(err instanceof Error ? err : new Error(String(err)));
      }
    );
    return () => unsub();
  }, [plcId, user]);

  return useMemo(
    () => ({ presence, loading, error }),
    [presence, loading, error]
  );
}

export type { PlcPresence };
