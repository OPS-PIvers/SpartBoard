// S14-S17: one attached student's shared accommodations, for support staff on the Caseload page.
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import type { StudentOverride } from '@/types';
import { StandingAccommodationRules } from '@/components/classes/StandingAccommodationRules';
import { AccommodationChanges } from '@/components/classes/AccommodationChanges';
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
  type StaffSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';

const ALL = '_all';

export interface SharedAccommodationsEditorProps {
  studentSourcedId: string;
  /** "Last, First", resolved from ClassLink by the host. */
  studentName: string;
  /** Heading; defaults to the student's name. */
  title?: string;
  /** Class id to its display name. */
  classNames: Record<string, string>;
  readAloudAvailable: boolean;
  speechToTextAvailable: boolean;
  /** A teacher sets each Class's adjustments, never the student-wide set. */
  classOnly?: boolean;
  /** Swappable for the dev harness. */
  load?: (studentSourcedId: string) => Promise<StaffSharedSets>;
  save?: (input: SaveSharedInput) => Promise<void>;
}

export const SharedAccommodationsEditor: React.FC<
  SharedAccommodationsEditorProps
> = ({
  studentSourcedId,
  studentName,
  title = studentName,
  classNames,
  readAloudAvailable,
  speechToTextAvailable,
  classOnly = false,
  load = fetchStaffSharedSets,
  save = saveSharedAccommodations,
}) => {
  const { t } = useTranslation();
  const [sets, setSets] = useState<StaffSharedSets | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setScope] = useState(ALL);
  const [draft, setDraft] = useState<StudentOverride | null>(null);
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
    classOnly && picked === ALL
      ? (sets?.classes[0]?.classlinkClassId ?? ALL)
      : picked;
  const scopeClass = sets?.classes.find((c) => c.classlinkClassId === scope);
  const saved = useMemo<StudentOverride>(() => {
    if (!sets) return {};
    if (scope === ALL) return (sets.wide?.override ?? {}) as StudentOverride;
    return mergeSupportAccommodations(
      sets.wide,
      scopeClass?.cls
    ) as StudentOverride;
  }, [sets, scope, scopeClass]);
  const changes = useMemo(
    () =>
      scope === ALL
        ? (sets?.wide?.changes ?? {})
        : mergeSupportAccommodationChanges(sets?.wide, scopeClass?.cls),
    [sets, scope, scopeClass]
  );
  const value = draft ?? saved;
  const patch = diffStanding(saved, value);
  const dirty = !isEmptyPatch(patch);

  const selectScope = (next: string) => {
    setScope(next);
    setDraft(null);
    setSaveError(false);
  };

  const handleSave = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      await save({
        studentSourcedId,
        classlinkClassId: scope === ALL ? null : scope,
        teacherUid: scope === ALL ? null : (scopeClass?.teacherUid ?? null),
        ...patch,
      });
      setDraft(null);
      setReloadKey((k) => k + 1);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <p className="text-sm font-semibold text-slate-600">
          {t('supportStaff.accommodations.loadFailed', {
            defaultValue: 'Could not load accommodations.',
          })}
        </p>
        <button
          type="button"
          {...tourAttr('caseload.accommodations-retry')}
          onClick={() => setReloadKey((k) => k + 1)}
          className="text-sm font-bold text-brand-blue-primary hover:underline"
        >
          {t('common.tryAgain', { defaultValue: 'Try again' })}
        </button>
      </div>
    );
  }

  if (!sets) {
    return (
      <div className="flex justify-center py-10 text-slate-400">
        <Loader2 size={20} className="animate-spin" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-bold text-slate-800">{title}</h3>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <span className="font-semibold">
            {t('supportStaff.accommodations.appliesTo', {
              defaultValue: 'Applies to',
            })}
          </span>
          <select
            {...tourAttr('caseload.accommodations-scope')}
            value={scope}
            onChange={(e) => selectScope(e.target.value)}
            className="min-h-9 min-w-0 max-w-[16rem] rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800"
          >
            {!classOnly && (
              <option value={ALL}>
                {t('supportStaff.accommodations.allClasses', {
                  defaultValue: 'All classes',
                })}
              </option>
            )}
            {sets.classes.map((c) => (
              <option key={c.classlinkClassId} value={c.classlinkClassId}>
                {classNames[c.classlinkClassId] ?? c.classlinkClassId}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-inset px-4 py-3 pb-6">
        <StandingAccommodationRules
          override={value}
          onUpdate={(fn) => setDraft((prev) => fn(prev ?? saved))}
          readAloudAvailable={readAloudAvailable}
          speechToTextAvailable={speechToTextAvailable}
        />
        <AccommodationChanges changes={changes} />
      </div>
      <div className="flex flex-col items-center gap-2 border-t border-slate-200 px-3 py-3">
        {saveError && (
          <p
            role="alert"
            className="text-sm font-semibold text-brand-red-primary"
          >
            {t('supportStaff.accommodations.saveFailed', {
              defaultValue: 'Could not save. Try again.',
            })}
          </p>
        )}
        <button
          type="button"
          {...tourAttr('caseload.accommodations-save')}
          onClick={() => void handleSave()}
          disabled={!dirty || saving}
          className="min-w-32 rounded-lg bg-brand-blue-primary px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
        >
          {saving
            ? t('common.saving', { defaultValue: 'Saving' })
            : t('common.save', { defaultValue: 'Save' })}
        </button>
      </div>
    </div>
  );
};
