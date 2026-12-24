import React, { useMemo, useState } from 'react';
import type { AssignTranslationContext } from './AssignStudentPicker';
import { useTranslation } from 'react-i18next';
import { ChevronRight, SlidersHorizontal, Users } from 'lucide-react';
import { AssignAvailabilitySection } from './AssignAvailabilitySection';
import {
  chosenWorkKind,
  defaultAvailability,
  type WorkKindSetting,
} from '@/utils/assignAvailability';
import { scaledFont } from './assignWindowUtils';
import type { AssignPeriodAccessContext } from './AssignPeriodAccessSection';
import { AssignStudentPicker } from './AssignStudentPicker';
import {
  OverrideEditorRow,
  type OverrideEditorPeer,
  type OverrideEditorQuestion,
} from './OverrideEditorRow';
import { ModificationsList } from './assignStepper/ModificationsView';
import {
  clearedModifications,
  countModifications,
  effectiveRosterIdsFor,
  modificationRows,
} from './assignStepper/ModificationsView.helpers';
import type { ClassRoster, Rubric, StudentOverride } from '@/types';
import {
  resolveStudentTargetRef,
  studentTargetRefKey,
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';

export type { AssignTargetingValue } from '@/utils/studentTargetRef';
export { EMPTY_ASSIGN_TARGETING_VALUE } from '@/utils/studentTargetRef';

export type AssignTargetingKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing';

export interface AssignTargetingQuizContext {
  questions: OverrideEditorQuestion[];
  rubrics: Rubric[];
  translation?: AssignTranslationContext;
}

export interface AssignTargetingSectionProps {
  rosters: ClassRoster[];
  selectedRosterIds?: string[];
  value: AssignTargetingValue;
  onChange: (next: AssignTargetingValue) => void;
  kind: AssignTargetingKind;
  quizContext?: AssignTargetingQuizContext;
  readAloudAvailable?: boolean;
  speechToTextAvailable?: boolean;
  onExpand?: () => void;
  allowModifications?: boolean;
  canPickClasses?: boolean;
  useRosterDefaults?: boolean;
  cqScaled?: boolean;
  periodAccess?: AssignPeriodAccessContext;
  availabilityEachClass?: boolean;
  workKind?: WorkKindSetting;
  scheduleHidden?: boolean;
  noTopRule?: boolean;
}

const scaledIcon = (
  cqScaled: boolean | undefined,
  px: number,
  cqmin: number
): React.CSSProperties | undefined =>
  cqScaled
    ? {
        width: `min(${px}px, ${cqmin}cqmin)`,
        height: `min(${px}px, ${cqmin}cqmin)`,
      }
    : undefined;

function buildStudentIndex(
  rosters: ClassRoster[]
): Map<string, { name: string }> {
  const index = new Map<string, { name: string }>();
  for (const roster of rosters) {
    for (const student of roster.students) {
      const ref = resolveStudentTargetRef(student, roster);
      if (!ref) continue;
      index.set(studentTargetRefKey(ref), {
        name: `${student.firstName} ${student.lastName}`.trim(),
      });
    }
  }
  return index;
}

export const AssignTargetingSection: React.FC<AssignTargetingSectionProps> = ({
  rosters,
  selectedRosterIds,
  value,
  onChange,
  kind,
  quizContext,
  readAloudAvailable = false,
  speechToTextAvailable = false,
  onExpand,
  allowModifications = true,
  canPickClasses = true,
  useRosterDefaults = true,
  cqScaled = false,
  periodAccess,
  availabilityEachClass = true,
  workKind: workKindSetting,
  scheduleHidden = false,
  noTopRule = false,
}) => {
  const { t } = useTranslation();
  const speechToTextOn =
    speechToTextAvailable && (kind === 'quiz' || kind === 'writing');
  const [openedAt] = useState(() => new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const studentIndex = useMemo(() => buildStudentIndex(rosters), [rosters]);

  const selectedRows = useMemo(
    () =>
      value.targetStudents.map((ref) => {
        const key = studentTargetRefKey(ref);
        const entry = studentIndex.get(key);
        return {
          key,
          ref,
          name:
            entry?.name ??
            t('assignTargeting.unknownStudent', 'Unknown student'),
        };
      }),
    [value.targetStudents, studentIndex, t]
  );

  const effectiveRosterIds = useMemo(
    () => effectiveRosterIdsFor({ rosters, selectedRosterIds }),
    [selectedRosterIds, rosters]
  );

  const modificationCounts = useMemo(
    () =>
      countModifications(
        modificationRows({ rosters, selectedRosterIds, useRosterDefaults }),
        value
      ),
    [rosters, selectedRosterIds, useRosterDefaults, value]
  );
  const modifiedCount = modificationCounts.modified;
  const skippedCount = modificationCounts.skipped;

  const clearModifications = () => onChange(clearedModifications(value));

  const patch = (next: Partial<AssignTargetingValue>) =>
    onChange({ ...value, ...next });

  const workKind = chosenWorkKind(value, workKindSetting);

  const setOverrideForKey = (key: string, override: StudentOverride) =>
    patch({ overridesByKey: { ...value.overridesByKey, [key]: override } });

  const removeStudent = (key: string) => {
    const nextStudents = value.targetStudents.filter(
      (ref) => studentTargetRefKey(ref) !== key
    );
    const nextOverrides = { ...value.overridesByKey };
    delete nextOverrides[key];
    patch({ targetStudents: nextStudents, overridesByKey: nextOverrides });
  };

  const openModifications = () => {
    setExpanded(true);
    onExpand?.();
  };

  const collapse = () =>
    onChange({
      ...EMPTY_ASSIGN_TARGETING_VALUE,
      openAt: value.openAt,
      closeAt: value.closeAt,
      dueAt: value.dueAt,
      periodPlan: value.periodPlan,
      availability: value.availability,
    });

  const modificationsSummary =
    skippedCount > 0 || modifiedCount > 0
      ? [
          skippedCount > 0
            ? t('assignTargeting.summarySkipped', '{{count}} skipped', {
                count: skippedCount,
              })
            : null,
          modifiedCount > 0
            ? t('assignTargeting.summaryModified', '{{count}} modified', {
                count: modifiedCount,
              })
            : null,
        ]
          .filter(Boolean)
          .join(', ')
      : null;

  const classSection = !expanded ? (
    <div className="border-t border-slate-200/70 pt-3">
      <button
        type="button"
        onClick={openModifications}
        aria-expanded={false}
        {...tourAttr('assign-targeting.open')}
        className={
          cqScaled
            ? 'group flex w-full items-center gap-2 py-1 font-bold text-brand-blue-dark hover:text-brand-blue-primary transition-colors'
            : 'group flex w-full items-center gap-2 py-1 text-sm font-bold text-brand-blue-dark hover:text-brand-blue-primary transition-colors'
        }
        style={scaledFont(cqScaled, 14, 5.5)}
      >
        <SlidersHorizontal
          className={
            cqScaled
              ? 'text-brand-blue-primary'
              : 'w-4 h-4 text-brand-blue-primary'
          }
          style={scaledIcon(cqScaled, 16, 4.5)}
          aria-hidden="true"
        />
        {t('assignTargeting.expandAffordance', 'Edit or add modifications')}
        {modificationsSummary && (
          <span className="font-medium text-slate-500">
            {`— ${modificationsSummary}`}
          </span>
        )}
        <ChevronRight
          aria-hidden="true"
          className={
            cqScaled
              ? 'ml-auto text-slate-400'
              : 'ml-auto w-4 h-4 text-slate-400'
          }
          style={scaledIcon(cqScaled, 16, 4.5)}
        />
      </button>
    </div>
  ) : (
    <div className="border-t border-slate-200/70 pt-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className={
            cqScaled
              ? 'font-bold text-brand-blue-dark'
              : 'text-sm font-bold text-brand-blue-dark'
          }
          style={scaledFont(cqScaled, 14, 5.5)}
        >
          {t('assignTargeting.modificationsLabel', 'Modifications')}
        </span>
        <div className="flex items-center gap-3">
          {(modifiedCount > 0 || skippedCount > 0) && (
            <button
              type="button"
              onClick={clearModifications}
              {...tourAttr('assign-targeting.clear')}
              className={
                cqScaled
                  ? 'font-medium text-slate-500 hover:text-brand-red-primary transition-colors'
                  : 'text-xs font-medium text-slate-500 hover:text-brand-red-primary transition-colors'
              }
              style={scaledFont(cqScaled, 12, 4.5)}
            >
              {t(
                'assignTargeting.clearModifications',
                'Clear all modifications'
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded(false)}
            {...tourAttr('assign-targeting.collapse')}
            className={
              cqScaled
                ? 'font-medium text-slate-500 hover:text-slate-700 transition-colors'
                : 'text-xs font-medium text-slate-500 hover:text-slate-700 transition-colors'
            }
            style={scaledFont(cqScaled, 12, 4.5)}
          >
            {t('assignTargeting.collapse', 'Done')}
          </button>
        </div>
      </div>

      <ModificationsList
        rosters={rosters}
        selectedRosterIds={selectedRosterIds}
        useRosterDefaults={useRosterDefaults}
        value={value}
        onChange={onChange}
        quizMode={kind === 'quiz'}
        writingMode={kind === 'writing'}
        quizContext={quizContext}
        readAloudAvailable={readAloudAvailable}
        speechToTextAvailable={speechToTextOn}
        canPickClasses={canPickClasses}
        cqScaled={cqScaled}
        showAll={showAll}
        onShowAllChange={setShowAll}
      />
    </div>
  );

  const legacySection = (
    <div className="border-t border-slate-200/70 pt-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className={
            cqScaled
              ? 'font-bold text-brand-blue-dark'
              : 'text-sm font-bold text-brand-blue-dark'
          }
          style={scaledFont(cqScaled, 14, 5.5)}
        >
          {t('assignTargeting.sectionLabel', 'Individual students & overrides')}
        </span>
        <button
          type="button"
          onClick={collapse}
          {...tourAttr('assign-targeting.revert')}
          className={
            cqScaled
              ? 'font-medium text-slate-500 hover:text-slate-700 transition-colors'
              : 'text-xs font-medium text-slate-500 hover:text-slate-700 transition-colors'
          }
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          {t('assignTargeting.revertToClass', 'Assign to whole class')}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          {...tourAttr('assign-targeting.choose-students')}
          className={
            cqScaled
              ? 'inline-flex items-center gap-1.5 rounded-md bg-brand-blue-primary px-3 py-1.5 font-semibold text-white hover:bg-brand-blue-dark transition-colors'
              : 'inline-flex items-center gap-1.5 rounded-md bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-blue-dark transition-colors'
          }
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          <Users
            className={cqScaled ? undefined : 'w-3.5 h-3.5'}
            style={scaledIcon(cqScaled, 14, 3.5)}
            aria-hidden="true"
          />
          {value.targetStudents.length > 0
            ? t('assignTargeting.editStudents', 'Edit students')
            : t('assignTargeting.chooseStudents', 'Choose students')}
        </button>
        {value.targetStudents.length > 0 && (
          <span
            className={cqScaled ? 'text-slate-500' : 'text-xs text-slate-500'}
            style={scaledFont(cqScaled, 12, 4.5)}
          >
            {t('assignTargeting.selectedCount', '{{count}} selected', {
              count: value.targetStudents.length,
            })}
          </span>
        )}
      </div>

      {selectedRows.length === 0 ? (
        <p
          className={cqScaled ? 'text-slate-500' : 'text-xs text-slate-500'}
          style={scaledFont(cqScaled, 12, 4.5)}
        >
          {t('assignTargeting.noStudentsYet', 'No students chosen.')}
        </p>
      ) : (
        <div className="space-y-2">
          {selectedRows.map((row) => {
            const peers: OverrideEditorPeer[] = selectedRows
              .filter((r) => r.key !== row.key)
              .map((r) => ({
                id: r.key,
                name: r.name,
                override: value.overridesByKey[r.key] ?? {},
              }));
            return (
              <div key={row.key} className="flex items-start gap-2">
                <div className="flex-1">
                  <OverrideEditorRow
                    studentName={row.name}
                    override={value.overridesByKey[row.key] ?? {}}
                    onChange={(next) => setOverrideForKey(row.key, next)}
                    quizMode={kind === 'quiz'}
                    writingMode={kind === 'writing'}
                    readAloudAvailable={readAloudAvailable}
                    speechToTextAvailable={speechToTextOn}
                    questions={quizContext?.questions ?? []}
                    rubrics={quizContext?.rubrics ?? []}
                    peers={peers}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => removeStudent(row.key)}
                  {...tourFieldAttr(
                    'assign-targeting.remove-student',
                    'assign',
                    row.key
                  )}
                  className={
                    cqScaled
                      ? 'font-medium text-slate-400 hover:text-brand-red-primary transition-colors'
                      : 'mt-1 text-xs font-medium text-slate-400 hover:text-brand-red-primary transition-colors'
                  }
                  style={
                    cqScaled
                      ? {
                          marginTop: 'min(4px, 1cqmin)',
                          ...scaledFont(cqScaled, 12, 4.5),
                        }
                      : undefined
                  }
                  aria-label={t(
                    'assignTargeting.removeStudent',
                    'Remove {{name}}',
                    {
                      name: row.name,
                    }
                  )}
                >
                  {t('assignTargeting.remove', 'Remove')}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <AssignStudentPicker
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        rosters={rosters}
        selected={value.targetStudents}
        overridesByKey={value.overridesByKey}
        selectedGroupIds={value.targetGroupIds}
        translation={quizContext?.translation}
        onConfirm={(selected, overridesByKey, groupIds) => {
          const readded = new Set(selected.map(studentTargetRefKey));
          patch({
            targetStudents: selected,
            overridesByKey,
            targetGroupIds: groupIds,
            excludedStudents: (value.excludedStudents ?? []).filter(
              (ref) => !readded.has(studentTargetRefKey(ref))
            ),
          });
          setPickerOpen(false);
        }}
      />
    </div>
  );

  return (
    <div className="space-y-3">
      {scheduleHidden ? null : (
        <AssignAvailabilitySection
          value={
            value.availability ??
            defaultAvailability(openedAt, !!periodAccess, workKind, {
              rosters: rosters.filter((r) => effectiveRosterIds.includes(r.id)),
              bellWindow: periodAccess?.bellWindow,
            })
          }
          onChange={(availability) => patch({ availability })}
          rosters={rosters.filter((r) => effectiveRosterIds.includes(r.id))}
          periodAccess={periodAccess}
          eachClass={availabilityEachClass}
          cqScaled={cqScaled}
          noTopRule={noTopRule}
          workKind={workKind}
          onWorkKindChange={
            workKindSetting && !workKindSetting.locked
              ? (next, availability) => patch({ workKind: next, availability })
              : undefined
          }
        />
      )}
      {value.targetMode === 'students' &&
      (value.excludedStudents ?? []).length === 0
        ? legacySection
        : allowModifications
          ? classSection
          : null}
    </div>
  );
};
