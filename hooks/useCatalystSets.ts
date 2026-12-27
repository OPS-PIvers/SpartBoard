import { useState, useEffect, useCallback } from 'react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import {
  CatalystRoutine,
  CatalystSet,
  WidgetType,
  AddWidgetOverrides,
} from '@/types';
import { loadInitialCatalystSets } from '@/utils/initialCatalystSets';
import { FIREBASE_APP_ID } from '@/config/firebaseAppId';

export function useCatalystSets() {
  const [sets, setSets] = useState<CatalystSet[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (isAuthBypass) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auth-bypass short-circuit of the Firestore load
      setSets([]);
      setLoading(false);
      return;
    }

    setLoading(true);

    const ref = collection(
      db,
      'artifacts',
      FIREBASE_APP_ID,
      'public',
      'data',
      'catalystSets'
    );

    const unsub = onSnapshot(
      query(ref),
      async (snapshot) => {
        if (!snapshot.empty) {
          const items: CatalystSet[] = [];
          snapshot.forEach((doc) => {
            items.push({ ...doc.data(), id: doc.id } as CatalystSet);
          });
          items.sort((a, b) => a.id.localeCompare(b.id));
          setSets(items);
          setLoading(false);
        } else {
          setSets(await loadInitialCatalystSets());
          setLoading(false);
        }
      },
      (err) => {
        console.error('Failed to subscribe to catalyst sets:', err);
        setLoading(false);
      }
    );

    return () => unsub();
  }, []);

  const executeRoutine = useCallback(
    (
      routine: CatalystRoutine,
      addWidget: (type: WidgetType, overrides?: AddWidgetOverrides) => void,
      options?: {
        cleanSlate?: boolean;
        deleteAllWidgets?: () => void;
      }
    ) => {
      if (options?.cleanSlate) {
        options.deleteAllWidgets?.();
      }

      routine.widgets.forEach((widget) => {
        const { z: _z, ...widgetWithoutZ } = widget;
        addWidget(widgetWithoutZ.type, {
          ...widgetWithoutZ,
          id: crypto.randomUUID(),
          config: structuredClone(widget.config),
        });
      });
    },
    []
  );

  return { sets, loading, executeRoutine };
}
