import { useCallback, useSyncExternalStore } from 'react';
import {
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, isConfigured } from '@/config/firebase';
import type { GuidedLearningSet, WidgetType } from '@/types';
import type { HelpAudience } from '@/types/helpCenter';
import { loadBuildingSet } from '@/hooks/useGuidedLearning';
import { assertGuidedLearningDocFits } from '@/utils/firestoreDocSize';
import { logError } from '@/utils/logError';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { OPERATOR_ORG_ID } from '@/functions/src/shared/organization';
import {
  buildTourContent,
  GL_TOURS_COLLECTION,
  parsePublishedTour,
  TOURS_META_ID,
  type PublishedTour,
} from './tourSnapshot';
import { isWebTourSet } from '@/components/widgets/GuidedLearning/utils/liveTour';
import { tourStepsOf, tourWidgetTypes } from './tourSession';
import {
  tourConditionsHold,
  type TourConditionCheck,
} from '@/config/tourConditions';

const tourRef = (id: string) => doc(db, GL_TOURS_COLLECTION, id);

export async function publishTour(
  set: GuidedLearningSet,
  uid: string,
  audience: HelpAudience = 'teachers'
): Promise<void> {
  const orgId =
    (set as { orgId?: string }).orgId ??
    (await sessionDistrictStamp()).orgId ??
    OPERATOR_ORG_ID;
  const data = {
    orgId,
    set: buildTourContent(set),
    publishedAt: Date.now(),
    publishedBy: uid,
    ...(audience === 'students' && { audience }),
  };
  assertGuidedLearningDocFits(`${GL_TOURS_COLLECTION}/${set.id}`, data);
  await setDoc(tourRef(set.id), data);
}

export async function clearStudentTourMarker(setId: string): Promise<void> {
  const snap = await getDoc(tourRef(setId));
  if (snap.exists() && snap.data().audience === 'students')
    await updateDoc(tourRef(setId), { audience: deleteField() });
}

export async function loadPublishedTour(
  setId: string
): Promise<PublishedTour | null> {
  const snap = await getDoc(tourRef(setId));
  return snap.exists() ? parsePublishedTour(setId, snap.data()) : null;
}

export async function loadRunnableTour(
  setId: string
): Promise<GuidedLearningSet | null> {
  const snap = await getDoc(tourRef(setId));
  const set = snap.exists()
    ? (parsePublishedTour(setId, snap.data())?.set ?? null)
    : (await getDoc(tourRef(TOURS_META_ID))).exists()
      ? null
      : await loadBuildingSet(setId);
  return set && !isWebTourSet(set) ? set : null;
}

interface DocEntry {
  refs: number;
  loaded: boolean;
  exists: boolean;
  tour: PublishedTour | null;
  unsub: () => void;
}

const entries = new Map<string, DocEntry>();
const listeners = new Set<() => void>();
const legacy = new Map<string, boolean>();
const legacyPending = new Set<string>();
let version = 0;

const notify = () => {
  version++;
  listeners.forEach((l) => l());
};

const markerMissing = (): boolean => {
  const meta = entries.get(TOURS_META_ID);
  return !!meta?.loaded && !meta.exists;
};

const checkLegacy = (id: string) => {
  if (legacy.has(id) || legacyPending.has(id)) return;
  legacyPending.add(id);
  void loadBuildingSet(id)
    .then((set) => !!set && tourStepsOf(set).length > 0)
    .catch(() => false)
    .then((has) => {
      legacyPending.delete(id);
      legacy.set(id, has);
      notify();
    });
};

const afterChange = () => {
  if (markerMissing()) {
    entries.forEach((e, id) => {
      if (id !== TOURS_META_ID && e.loaded && !e.exists) checkLegacy(id);
    });
  }
  notify();
};

const watchDoc = (id: string): (() => void) => {
  let entry = entries.get(id);
  if (!entry) {
    const created: DocEntry = {
      refs: 0,
      loaded: false,
      exists: false,
      tour: null,
      unsub: () => undefined,
    };
    entry = created;
    entries.set(id, created);
    if (!isConfigured) {
      created.loaded = true;
    } else {
      created.unsub = onSnapshot(
        tourRef(id),
        (snap) => {
          created.loaded = true;
          created.exists = snap.exists();
          created.tour = created.exists
            ? parsePublishedTour(id, snap.data())
            : null;
          afterChange();
        },
        (err) => {
          logError('publishedTours listener', err, { id });
          created.loaded = true;
          created.exists = true;
          created.tour = null;
          afterChange();
        }
      );
    }
  }
  const watched = entry;
  watched.refs++;
  return () => {
    watched.refs--;
    if (watched.refs > 0) return;
    watched.unsub();
    entries.delete(id);
  };
};

export function watchTours(
  ids: readonly string[],
  onChange: () => void
): () => void {
  listeners.add(onChange);
  const stops = [TOURS_META_ID, ...ids].map(watchDoc);
  return () => {
    listeners.delete(onChange);
    stops.forEach((stop) => stop());
  };
}

export const getToursVersion = (): number => version;

export function readPublishedTour(id: string): {
  loaded: boolean;
  tour: PublishedTour | null;
} {
  const entry = entries.get(id);
  return { loaded: !!entry?.loaded, tour: entry?.tour ?? null };
}

export function usePublishedTour(setId: string): {
  loaded: boolean;
  tour: PublishedTour | null;
} {
  const subscribe = useCallback(
    (onChange: () => void) => watchTours([setId], onChange),
    [setId]
  );
  useSyncExternalStore(subscribe, getToursVersion, getToursVersion);
  return readPublishedTour(setId);
}

export const canUseTourWidgets = (
  set: Pick<GuidedLearningSet, 'tourSetup' | 'steps'>,
  canUse?: (type: WidgetType) => boolean
): boolean => !canUse || tourWidgetTypes(set).every((type) => canUse(type));

export function isTourRunnable(
  id: string,
  canUse?: (type: WidgetType) => boolean
): boolean | undefined {
  const entry = entries.get(id);
  if (!entry?.loaded) return undefined;
  if (entry.exists) {
    return (
      !!entry.tour &&
      !isWebTourSet(entry.tour.set) &&
      tourStepsOf(entry.tour.set).length > 0 &&
      canUseTourWidgets(entry.tour.set, canUse)
    );
  }
  const meta = entries.get(TOURS_META_ID);
  if (!meta?.loaded) return undefined;
  if (meta.exists) return false;
  return legacy.get(id);
}

export const tourShowsFor = (id: string, check: TourConditionCheck): boolean =>
  tourConditionsHold(entries.get(id)?.tour?.set.tourSetup?.showWhen, check);

export const __resetPublishedToursForTests = (): void => {
  entries.forEach((e) => e.unsub());
  entries.clear();
  listeners.clear();
  legacy.clear();
  legacyPending.clear();
  version = 0;
};
