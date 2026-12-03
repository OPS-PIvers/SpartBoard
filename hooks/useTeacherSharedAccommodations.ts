// The signed-in teacher's shared accommodation sets (support staff, S14/S15), loaded once and shared by every roster hook.
import { useContext, useEffect, useSyncExternalStore } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { isAuthBypass } from '@/config/firebase';
import { SUPPORT_STAFF_FEATURE_ID } from '@/utils/supportStaff/contract';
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

/** A tab that comes back after this long reloads, so edits made elsewhere show up. */
export const SHARED_SETS_STALE_MS = 30_000;
const SAVE_SETTLE_MS = 300;

/** Reloads the sets; every caller shares one load, and a call during a load runs one more after it. */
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

// Any save, from any screen, reloads the signed-in teacher's sets once the saves settle.
onSharedAccommodationsSaved(() => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (loadedFor) void refreshTeacherSharedSets(loadedFor);
  }, SAVE_SETTLE_MS);
});

/** Test hook: forget everything loaded. */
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

/** Null until loaded, flag off, or no support staff students; `fresh` reloads on mount for screens that must show the latest edits. */
export function useTeacherSharedAccommodations(
  uid: string | null,
  { fresh = false }: { fresh?: boolean } = {}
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
      // One load for every screen using the hook, not one each.
      if (loadedFor === uid && inFlight) return;
      if (loadedFor === uid && Date.now() - loadedAt < SHARED_SETS_STALE_MS)
        return;
      void refreshTeacherSharedSets(uid);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [enabled, uid]);
  const sets = useSyncExternalStore(subscribe, getSnapshot);
  return enabled && loadedFor === uid ? sets : null;
}

let carrying: Promise<void> | null = null;

/** S15: once the sets are loaded, the teacher's roster defaults for attached students carry in as Class adjustments. */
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
