import { useContext, useEffect, useSyncExternalStore } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { isAuthBypass } from '@/config/firebase';
import { SUPPORT_STAFF_FEATURE_ID } from '@/functions/src/shared/supportStaff';
import {
  carryInRosterDefaults,
  fetchTeacherSharedSets,
  onSharedAccommodationsSaved,
  type TeacherSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';
import type { ClassRoster } from '@/types';
import { logError } from '@/utils/logError';

let snapshot: TeacherSharedSets | null = null;
let loadedFor: string | null = null;
let loadedAt = 0;
let inFlight: Promise<void> | null = null;
let again = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const carryFailed = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = () => snapshot;

export const SHARED_SETS_STALE_MS = 30_000;
export const SHARED_SETS_POLL_MS = 30_000;
const JUST_LOADED_MS = 5_000;
const SAVE_SETTLE_MS = 300;

export function refreshTeacherSharedSets(uid: string): Promise<void> {
  if (loadedFor !== uid) {
    snapshot = null;
    carryFailed.clear();
    inFlight = null;
    again = false;
    emit();
  } else if (inFlight) {
    again = true;
    return inFlight;
  }
  loadedFor = uid;
  const run: Promise<void> = fetchTeacherSharedSets()
    .then((sets) => {
      if (loadedFor !== uid) return;
      snapshot = Object.keys(sets).length > 0 ? sets : null;
      loadedAt = Date.now();
      emit();
    })
    .catch((err: unknown) => logError('teacherSharedSets.load', err))
    .finally(() => {
      if (inFlight !== run) return;
      inFlight = null;
      if (again && loadedFor === uid) {
        again = false;
        void refreshTeacherSharedSets(uid);
      }
    });
  inFlight = run;
  return run;
}

onSharedAccommodationsSaved(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (loadedFor) void refreshTeacherSharedSets(loadedFor);
  }, SAVE_SETTLE_MS);
});

export function resetTeacherSharedSetsForTest(): void {
  snapshot = null;
  loadedFor = null;
  loadedAt = 0;
  inFlight = null;
  again = false;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  carryFailed.clear();
  listeners.clear();
}

export function useTeacherSharedAccommodations(
  uid: string | null,
  { fresh = false, watch = false }: { fresh?: boolean; watch?: boolean } = {}
): TeacherSharedSets | null {
  const auth = useContext(AuthContext);
  const enabled =
    !!uid &&
    !isAuthBypass &&
    auth?.canAccessFeature?.(SUPPORT_STAFF_FEATURE_ID) === true;
  useEffect(() => {
    if (!enabled || !uid) return;
    if (fresh || loadedFor !== uid) void refreshTeacherSharedSets(uid);
  }, [enabled, uid, fresh]);
  useEffect(() => {
    if (!enabled || !uid) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (loadedFor === uid && inFlight) return;
      if (loadedFor === uid && Date.now() - loadedAt < SHARED_SETS_STALE_MS)
        return;
      void refreshTeacherSharedSets(uid);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, uid]);
  useEffect(() => {
    if (!enabled || !uid || !watch) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (loadedFor !== uid || !snapshot || inFlight) return;
      void refreshTeacherSharedSets(uid);
    }, SHARED_SETS_POLL_MS);
    return () => clearInterval(timer);
  }, [enabled, uid, watch]);
  const sets = useSyncExternalStore(subscribe, getSnapshot);
  return enabled && loadedFor === uid ? sets : null;
}

export function useFreshSharedAccommodations(open: boolean): void {
  const auth = useContext(AuthContext);
  const uid = auth?.user?.uid ?? null;
  const enabled =
    open &&
    !!uid &&
    !isAuthBypass &&
    auth?.canAccessFeature?.(SUPPORT_STAFF_FEATURE_ID) === true;
  useEffect(() => {
    if (!enabled || !uid) return;
    if (
      loadedFor === uid &&
      (inFlight || Date.now() - loadedAt < JUST_LOADED_MS)
    )
      return;
    void refreshTeacherSharedSets(uid);
  }, [enabled, uid]);
}

let carrying: Promise<void> | null = null;

export function useCarryInRosterDefaults(
  uid: string | null,
  sets: TeacherSharedSets | null,
  rosters: ClassRoster[]
): void {
  useEffect(() => {
    if (!uid || !sets || carrying) return;
    const loaded = rosters.filter((r) => !r.loadError && r.students.length > 0);
    if (loaded.length === 0) return;
    carrying = carryInRosterDefaults(loaded, sets, carryFailed)
      .then(() => undefined)
      .catch((err: unknown) => logError('teacherSharedSets.carryIn', err))
      .finally(() => {
        carrying = null;
      });
  }, [uid, sets, rosters]);
}
