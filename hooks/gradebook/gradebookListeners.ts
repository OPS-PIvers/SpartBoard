import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  DEFAULT_PROFICIENCY_SCALE,
  GRADEBOOK_COLLECTIONS,
  ORG_GRADEBOOK_SETTINGS_ID,
  type GradingPeriod,
  type GradingPeriodSetDoc,
  type ProficiencyScale,
} from '@/functions/src/shared/gradebookCore';
import { parseProficiencyScale } from '@/utils/gradebook/settingsConfig';

interface Keyed<T> {
  key: string;
  value: T;
}

export function useKeyedListener<T>(
  key: string,
  subscribe: (
    set: (value: T) => void,
    fail: (err: unknown) => void
  ) => () => void
): { value: T | null; loaded: boolean; error: boolean } {
  const [state, setState] = useState<Keyed<T> | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return undefined;
    return subscribe(
      (value) => {
        setState({ key, value });
        setErrorKey((k) => (k === key ? null : k));
      },
      (err) => {
        logError('useKeyedListener', err, { key });
        setErrorKey(key);
      }
    );
    // `subscribe` is rebuilt every render; `key` captures everything it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const loaded = state !== null && state.key === key;
  return {
    value: loaded ? state.value : null,
    loaded,
    error: errorKey === key,
  };
}

export const docsOf = <T>(snap: {
  docs: { data: () => DocumentData }[];
}): T[] => snap.docs.map((d) => d.data() as T);

export function useGradingPeriods(
  orgId: string | null,
  buildingIds: readonly string[]
): GradingPeriod[] {
  const periodSets = useKeyedListener<GradingPeriodSetDoc[]>(
    orgId ?? '',
    (set, fail) =>
      onSnapshot(
        query(
          collection(db, GRADEBOOK_COLLECTIONS.periodSets),
          where('orgId', '==', orgId)
        ),
        (snap) => set(docsOf<GradingPeriodSetDoc>(snap)),
        fail
      )
  );
  const buildingKey = buildingIds.join('|');
  return useMemo(() => {
    const sets = periodSets.value ?? [];
    const buildings = buildingKey ? buildingKey.split('|') : [];
    const match =
      sets.find((s) => s.buildingIds.some((b) => buildings.includes(b))) ??
      null;
    return [...(match?.periods ?? [])].sort((a, b) =>
      a.start.localeCompare(b.start)
    );
  }, [periodSets.value, buildingKey]);
}

export function useDistrictScale(enabled: boolean): ProficiencyScale {
  const scale = useKeyedListener<ProficiencyScale>(
    enabled ? ORG_GRADEBOOK_SETTINGS_ID : '',
    (set, fail) =>
      onSnapshot(
        doc(db, 'admin_settings', ORG_GRADEBOOK_SETTINGS_ID),
        (snap) => set(parseProficiencyScale(snap.data())),
        fail
      )
  );
  return scale.value ?? DEFAULT_PROFICIENCY_SCALE;
}
