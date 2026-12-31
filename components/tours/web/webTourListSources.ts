import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, isConfigured } from '@/config/firebase';
import {
  GL_TOURS_COLLECTION,
  parsePublishedTour,
  type PublishedTour,
} from '@/components/tours/tourSnapshot';
import { isGlobalAdminDoc, type AdminDocProvenance } from '@/utils/superAdmin';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { parseTourCounts, type TourCounts } from './useTourCounts';
import { webToursDevSeed } from './webToursDevSeed';
import type { TourHealthCounts } from '@/functions/src/shared/tour/webTourHealthRule';

export interface TourStatsSnapshot {
  counts: TourCounts | null;
  health: TourHealthCounts | null;
  confirmed: boolean;
}

const amount = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

export function parseTourHealth(data: unknown): TourHealthCounts | null {
  const d = (data ?? {}) as Record<string, unknown>;
  if (typeof d.v !== 'number' || !d.steps || typeof d.steps !== 'object')
    return null;
  return {
    v: d.v,
    runs: amount(d.runs),
    done: amount(d.done),
    steps: Object.fromEntries(
      Object.entries(d.steps as Record<string, unknown>).map(([id, raw]) => {
        const step = (raw ?? {}) as Record<string, unknown>;
        return [id, { misses: amount(step.misses), weak: amount(step.weak) }];
      })
    ),
  };
}

export function watchPublishedWebTours(
  adminDoc: AdminDocProvenance | null,
  onChange: (tours: ReadonlyMap<string, PublishedTour>) => void,
  onError: (err: unknown) => void
): () => void {
  const seed = webToursDevSeed();
  if (seed || !isConfigured) {
    onChange(
      new Map(
        Object.entries(seed?.published ?? {}).flatMap(([id, tour]) =>
          tour ? [[id, tour] as const] : []
        )
      )
    );
    return () => undefined;
  }
  let confirmed = false;
  let stopped = false;
  let stop: (() => void) | null = null;
  const listen = ({ orgId }: { orgId?: string }) => {
    if (stopped) return;
    stop = onSnapshot(
      query(
        collection(db, GL_TOURS_COLLECTION),
        where('surface', '==', 'web'),
        ...(orgId ? [where('orgId', '==', orgId)] : [])
      ),
      { includeMetadataChanges: true },
      (snap) => {
        confirmed ||= !snap.metadata.fromCache;
        if (!confirmed) return;
        onChange(
          new Map(
            snap.docs.flatMap((d) => {
              const tour = parsePublishedTour(d.id, d.data());
              return tour ? [[d.id, tour] as const] : [];
            })
          )
        );
      },
      onError
    );
  };
  if (isGlobalAdminDoc(adminDoc)) listen({});
  else void sessionDistrictStamp().then(listen);
  return () => {
    stopped = true;
    stop?.();
  };
}

export function watchTourStats(
  setId: string,
  onChange: (stats: TourStatsSnapshot) => void,
  onError: (err: unknown) => void
): () => void {
  const seed = webToursDevSeed();
  if (seed || !isConfigured) {
    onChange({
      counts: seed?.counts[setId] ?? null,
      health: null,
      confirmed: true,
    });
    return () => undefined;
  }
  return onSnapshot(
    collection(db, GL_TOURS_COLLECTION, setId, 'stats'),
    { includeMetadataChanges: true },
    (snap) => {
      const data = (id: string): unknown =>
        snap.docs.find((d) => d.id === id)?.data();
      onChange({
        counts: parseTourCounts(data('counts')),
        health: parseTourHealth(data('health')),
        confirmed: !snap.metadata.fromCache,
      });
    },
    onError
  );
}
