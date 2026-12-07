// One student's shared accommodations as an editable draft: the single page editor and the stepper both use it.
import { useEffect, useMemo, useState } from 'react';
import type { StudentOverride } from '@/types';
import {
  mergeSupportAccommodationChanges,
  mergeSupportAccommodations,
} from '@/utils/supportStaff/contract';
import {
  diffStanding,
  fetchStaffSharedSets,
  isEmptyPatch,
  saveSharedAccommodations,
  type SaveSharedInput,
  type SetStartHoldInput,
  type StaffSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';

export const ALL_CLASSES = '_all';

export interface SharedAccommodationsDraftOptions {
  studentSourcedId: string;
  /** A teacher sets each Class's adjustments, never the student-wide set. */
  classOnly?: boolean;
  /** The Class to start on; defaults to all classes, or the first Class when classOnly. */
  initialScope?: string;
  load?: (studentSourcedId: string) => Promise<StaffSharedSets>;
  save?: (input: SaveSharedInput) => Promise<void>;
  setStartHold?: (input: SetStartHoldInput) => Promise<void>;
}

export function useSharedAccommodationsDraft({
  studentSourcedId,
  classOnly = false,
  initialScope = ALL_CLASSES,
  load = fetchStaffSharedSets,
  save = saveSharedAccommodations,
  setStartHold,
}: SharedAccommodationsDraftOptions) {
  const [sets, setSets] = useState<StaffSharedSets | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setScope] = useState(initialScope);
  const [draft, setDraft] = useState<StudentOverride | null>(null);
  const [holdDraft, setHoldDraft] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    load(studentSourcedId)
      .then((s) => {
        if (!live) return;
        setSets(s);
        setLoadError(false);
      })
      .catch(() => {
        if (live) setLoadError(true);
      });
    return () => {
      live = false;
    };
  }, [load, studentSourcedId, reloadKey]);

  const scope =
    classOnly && picked === ALL_CLASSES
      ? (sets?.classes[0]?.classlinkClassId ?? ALL_CLASSES)
      : picked;
  const scopeClass = sets?.classes.find((c) => c.classlinkClassId === scope);
  const saved = useMemo<StudentOverride>(() => {
    if (!sets) return {};
    if (scope === ALL_CLASSES)
      return (sets.wide?.override ?? {}) as StudentOverride;
    return mergeSupportAccommodations(
      sets.wide,
      scopeClass?.cls
    ) as StudentOverride;
  }, [sets, scope, scopeClass]);
  const changes = useMemo(
    () =>
      scope === ALL_CLASSES
        ? (sets?.wide?.changes ?? {})
        : mergeSupportAccommodationChanges(sets?.wide, scopeClass?.cls),
    [sets, scope, scopeClass]
  );
  const value = draft ?? saved;
  const patch = diffStanding(saved, value);
  const savedHold = scopeClass?.cls?.startHold === true;
  const hold = holdDraft ?? savedHold;
  const holdDirty = scopeClass !== undefined && hold !== savedHold;
  const dirty = !isEmptyPatch(patch) || holdDirty;

  const selectScope = (next: string) => {
    setScope(next);
    setDraft(null);
    setHoldDraft(null);
    setSaveError(false);
  };

  const update = (fn: (prev: StudentOverride) => StudentOverride) =>
    setDraft((prev) => fn(prev ?? saved));

  /** Resolves true once saved, or when there was nothing to save. */
  const submit = async (): Promise<boolean> => {
    if (!dirty) return true;
    if (saving) return false;
    setSaving(true);
    setSaveError(false);
    try {
      if (!isEmptyPatch(patch))
        await save({
          studentSourcedId,
          classlinkClassId: scope === ALL_CLASSES ? null : scope,
          teacherUid:
            scope === ALL_CLASSES ? null : (scopeClass?.teacherUid ?? null),
          ...patch,
        });
      if (holdDirty && scopeClass && setStartHold)
        await setStartHold({
          studentSourcedId,
          classlinkClassId: scopeClass.classlinkClassId,
          // A teacher's own Class needs no teacher id.
          teacherUid: classOnly ? null : scopeClass.teacherUid,
          on: hold,
        });
      setDraft(null);
      setHoldDraft(null);
      setReloadKey((k) => k + 1);
      return true;
    } catch {
      setSaveError(true);
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    sets,
    loadError,
    reload: () => setReloadKey((k) => k + 1),
    scope,
    scopeClass,
    selectScope,
    value,
    update,
    changes,
    hold,
    setHold: setHoldDraft,
    canHold: setStartHold !== undefined && scopeClass !== undefined,
    dirty,
    saving,
    saveError,
    submit,
  };
}
