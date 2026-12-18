import React, { useEffect, useRef, useState } from 'react';
import { deleteField, doc, runTransaction } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { CalendarEvent, CalendarGlobalConfig } from '@/types';
import {
  GoogleCalendarService,
  isSyncableCalendarId,
} from '@/utils/googleCalendarService';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';

export const AdminCalendarFetcher: React.FC = () => {
  const { user, isAdmin, featurePermissions, ensureGoogleScope } = useAuth();
  const BUILDINGS = useAdminBuildings();
  const [calendarToken, setCalendarToken] = useState<string | null>(null);

  const ensureGoogleScopeRef = useRef(ensureGoogleScope);
  // eslint-disable-next-line react-hooks/refs
  ensureGoogleScopeRef.current = ensureGoogleScope;

  const calendarPermission = featurePermissions.find(
    (p) => p.widgetType === 'calendar'
  );
  const config = calendarPermission?.config as CalendarGlobalConfig | undefined;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const token =
        isAdmin && config ? await ensureGoogleScope('calendar.readonly') : null;
      if (!cancelled) {
        setCalendarToken((prev) => (!!prev === !!token ? prev : token));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, config, ensureGoogleScope]);

  useEffect(() => {
    if (!isAdmin || !calendarToken || !config) return;

    const fetchAll = async () => {
      const freshToken =
        await ensureGoogleScopeRef.current('calendar.readonly');
      if (!freshToken) return;
      const calendarService = new GoogleCalendarService(freshToken);

      console.warn('[AdminCalendarFetcher] Starting background sync...');
      try {
        const now = new Date();
        const timeMin = new Date(now.setHours(0, 0, 0, 0)).toISOString();
        const timeMax = new Date(now.setDate(now.getDate() + 30)).toISOString();

        const buildingDefaults = canonicalizeBuildingKeyedRecord(
          config.buildingDefaults ?? {}
        );
        const synced: Record<
          string,
          { cachedEvents: CalendarEvent[]; lastProxySync: number }
        > = {};

        for (const building of BUILDINGS) {
          const canonicalId = canonicalBuildingId(building.id);
          const bConfig =
            config.buildingDefaults?.[canonicalId] ??
            buildingDefaults[canonicalId];
          const ids = (bConfig?.googleCalendarIds ?? []).filter((id) =>
            isSyncableCalendarId(id, user?.email)
          );

          if (ids.length === 0) {
            if (bConfig?.cachedEvents?.length) {
              synced[canonicalId] = {
                cachedEvents: [],
                lastProxySync: Date.now(),
              };
            }
            continue;
          }

          const lastSync = bConfig?.lastProxySync ?? 0;
          const frequencyMs =
            (config.updateFrequencyHours ?? 4) * 60 * 60 * 1000;

          if (Date.now() - lastSync < frequencyMs) {
            continue;
          }

          try {
            const allPromises = ids.map((id) =>
              calendarService.getEvents(id, timeMin, timeMax)
            );
            const results = await Promise.all(allPromises);
            const merged = results
              .flat()
              .sort((a, b) => a.date.localeCompare(b.date));

            synced[canonicalId] = {
              cachedEvents: merged,
              lastProxySync: Date.now(),
            };
          } catch (err) {
            console.error(
              `[AdminCalendarFetcher] Failed building ${building.id}:`,
              err
            );
          }
        }

        if (Object.keys(synced).length > 0) {
          const docRef = doc(db, 'feature_permissions', 'calendar');
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(docRef);
            const live = snap.data()?.config as
              CalendarGlobalConfig | undefined;
            const liveDefaults = canonicalizeBuildingKeyedRecord(
              live?.buildingDefaults ?? {}
            );
            const liveRaw = live?.buildingDefaults ?? {};
            const updates: Record<string, unknown> = {};
            for (const [id, cache] of Object.entries(synced)) {
              const liveEntry = liveRaw[id] ?? liveDefaults[id];
              if (!liveEntry) continue;
              updates[id] = { ...liveEntry, ...cache };
              for (const key of Object.keys(liveRaw)) {
                if (key !== id && canonicalBuildingId(key) === id) {
                  updates[key] = deleteField();
                }
              }
            }
            if (Object.keys(updates).length === 0) return;
            tx.set(
              docRef,
              {
                config: { buildingDefaults: updates },
                updatedAt: Date.now(),
              },
              { merge: true }
            );
          });
          console.warn('[AdminCalendarFetcher] Background sync complete.');
        }
      } catch (err) {
        console.error('[AdminCalendarFetcher] Global sync failed:', err);
      }
    };

    void fetchAll();

    const intervalId = setInterval(
      () => {
        void fetchAll();
      },
      60 * 60 * 1000
    );

    return () => clearInterval(intervalId);
    // `ensureGoogleScope` is intentionally NOT a dependency: it's read through
    // `ensureGoogleScopeRef` inside `fetchAll`, so the interval is created once
    // and survives token refreshes (listing it here would reset the 1-hour
    // timer on every refresh and the sync would never fire).
  }, [isAdmin, calendarToken, config, BUILDINGS, user?.email]);

  return null;
};
