// S14-S17: one attached student's shared accommodations, for support staff on the Caseload page.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Toggle } from '@/components/common/Toggle';
import { PageSelect } from '@/components/supportStaff/caseload/PageSelect';
import { StandingAccommodationRules } from '@/components/classes/StandingAccommodationRules';
import { AccommodationChanges } from '@/components/classes/AccommodationChanges';
import {
  ALL_CLASSES as ALL,
  useSharedAccommodationsDraft,
} from '@/hooks/supportStaff/useSharedAccommodationsDraft';
import type {
  SaveSharedInput,
  SetStartHoldInput,
  StaffSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';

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
  /** The Class to open on. */
  initialScope?: string;
  /** Swappable for the dev harness. */
  load?: (studentSourcedId: string) => Promise<StaffSharedSets>;
  save?: (input: SaveSharedInput) => Promise<void>;
  /** C25: saves "Takes tests with Support staff" for a Class; absent hides the switch. */
  setStartHold?: (input: SetStartHoldInput) => Promise<void>;
  /** Called after a save. */
  onSaved?: () => void;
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
  initialScope,
  load,
  save,
  setStartHold,
  onSaved,
}) => {
  const { t } = useTranslation();
  const {
    sets,
    loadError,
    reload,
    scope,
    selectScope,
    value,
    update,
    changes,
    hold,
    setHold: setHoldDraft,
    canHold,
    dirty,
    saving,
    saveError,
    submit,
  } = useSharedAccommodationsDraft({
    studentSourcedId,
    classOnly,
    initialScope,
    load,
    save,
    setStartHold,
  });
  const handleSave = async () => {
    if (!dirty || saving) return;
    if (await submit()) onSaved?.();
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
          onClick={reload}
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
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-t-xl border-b border-brand-blue-primary/20 bg-brand-blue-lighter px-4 py-3">
        <h3 className="text-base font-bold text-brand-blue-dark">{title}</h3>
        <PageSelect
          label={t('supportStaff.accommodations.appliesTo', {
            defaultValue: 'Applies to',
          })}
          anchor={tourAttr('caseload.accommodations-scope')}
          value={scope}
          onChange={selectScope}
          maxWidthClass="max-w-[16rem]"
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
        </PageSelect>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto scroll-inset px-4 py-3 pb-6">
        <StandingAccommodationRules
          override={value}
          onUpdate={update}
          readAloudAvailable={readAloudAvailable}
          speechToTextAvailable={speechToTextAvailable}
          emphasizeSet
        />
        {canHold && (
          <div
            className="mt-4 flex items-center justify-between gap-4 border-t border-slate-200 pt-4"
            title={t('supportStaff.startHold.title', {
              defaultValue:
                'Start shows an adult was there when the quiz began. It does not show the adult stayed.',
            })}
          >
            <div className="min-w-0">
              <p
                id="start-hold-label"
                className="text-sm font-semibold text-slate-800"
              >
                {t('supportStaff.startHold.label', {
                  defaultValue: 'Takes tests with Support staff',
                })}
              </p>
              <p id="start-hold-hint" className="text-sm text-slate-600">
                {t('supportStaff.startHold.hint', {
                  defaultValue:
                    "This student's quizzes in this class wait until an adult starts them.",
                })}
              </p>
            </div>
            <Toggle
              checked={hold}
              onChange={setHoldDraft}
              size="sm"
              label={t('supportStaff.startHold.label', {
                defaultValue: 'Takes tests with Support staff',
              })}
              describedBy="start-hold-hint"
              anchor={tourAttr('caseload.accommodations-start-hold')}
            />
          </div>
        )}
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
