// The signed-in teacher's shared accommodation sets (support staff, S14/S15), loaded once and shared by every roster hook.
import { useContext, useEffect, useSyncExternalStore } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { isAuthBypass } from '@/config/firebase';
import { SUPPORT_STAFF_FEATURE_ID } from '@/utils/supportStaff/contract';
import {
  carryInRosterDefaults,
  fetchTeacherSharedSets,
  type TeacherSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';
import type { ClassRoster } from '@/types';
import { logError } from '@/utils/logError';

let snapshot: TeacherSharedSets | null = null;
let loadedFor: string | null = null;
let inFlight: Promise<void> | null = null;
const carryFailed = new Set<string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = () => snapshot;

/** Reloads the sets; call after a save so every roster shows the new values. */
export function refreshTeacherSharedSets(uid: string): Promise<void> {
  if (loadedFor !== uid) {
    snapshot = null;
    carryFailed.clear();
    emit();
  }
  loadedFor = uid;
  const run = fetchTeacherSharedSets()
    .then((sets) => {
      if (loadedFor !== uid) return;
      snapshot = Object.keys(sets).length > 0 ? sets : null;
      emit();
    })
    .catch((err: unknown) => logError('teacherSharedSets.load', err))
    .finally(() => {
      if (inFlight === run) inFlight = null;
    });
  inFlight = run;
  return run;
}

/** Null until loaded, when the flag is off, or when no student in the teacher's Classes has support staff. */
export function useTeacherSharedAccommodations(
  uid: string | null
): TeacherSharedSets | null {
  const auth = useContext(AuthContext);
  const enabled =
    !!uid &&
    !isAuthBypass &&
    auth?.canAccessFeature?.(SUPPORT_STAFF_FEATURE_ID) === true;
  useEffect(() => {
    if (!enabled || !uid) return;
    if (loadedFor === uid) return;
    void refreshTeacherSharedSets(uid);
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
      .then((sent) => (sent > 0 ? refreshTeacherSharedSets(uid) : undefined))
      .catch((err: unknown) => logError('teacherSharedSets.carryIn', err))
      .finally(() => {
        carrying = null;
      });
  }, [uid, sets, rosters]);
}
