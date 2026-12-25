import React, { useState } from 'react';
import { Pause, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ClassRoster, Plc, VideoActivityAssignment } from '@/types';
import type { VideoAssignmentSettingsPatch } from '@/hooks/useVideoActivityAssignments';
import {
  storedWhenAvailability,
  closesWhenEnded,
  changedWindow,
  closesBeforeOpens,
  periodAccessWindowEdits,
  resolveAvailability,
  specForRoster,
  type AssignAvailability,
  type PeriodAccessWindowEdits,
} from '@/utils/assignAvailability';
import { untouchedClassDrop } from '@/utils/assignmentWindowEdit';
import {
  dueAtByClassIdFromRosters,
  earliestDueAt,
} from '@/utils/perClassDueDates';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import {
  getAssignStepTitle,
  type AssignStepDef,
} from '@/components/common/library/assignStepper/assignSteps';
import { AssignWhenStep } from '@/components/common/library/assignStepper/AssignWhenStep';
import { formatWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import { videoRuleStepDefs } from '@/components/common/library/assignStepper/videoRuleStepDefs';
import { useQuizRuleGates } from '@/components/common/library/assignStepper/QuizRuleStepGates';
import type { VideoAssignRules } from '@/components/common/library/assignStepper/VideoRuleStepValues';
import { SharingStep } from '@/components/common/library/assignStepper/SharingStep';
import {
  formatSharingValue,
  resolveSharingPlc,
  type SharingStepValue,
} from '@/components/common/library/assignStepper/SharingStep.format';
import {
  videoRulesFromAssignment,
  videoRulesPatch,
} from '../videoAssignmentSettings';

interface VideoAssignmentSettingsModalProps {
  assignment: VideoActivityAssignment;
  rosters: ClassRoster[];
  onClose: () => void;
  onSave: (patch: VideoAssignmentSettingsPatch) => Promise<void> | void;
  plcs?: readonly Plc[];
  onLinkPlc?: (plc: Plc) => Promise<void>;
}

function assignedRosters(
  a: VideoActivityAssignment,
  rosters: ClassRoster[]
): ClassRoster[] {
  if (a.rosterIds !== undefined)
    return rosters.filter((r) => a.rosterIds?.includes(r.id));
  const names = new Set(a.periodNames ?? (a.periodName ? [a.periodName] : []));
  return rosters.filter((r) => names.has(r.name));
}

export const VideoAssignmentSettingsModal: React.FC<
  VideoAssignmentSettingsModalProps
> = ({ assignment, rosters, onClose, onSave, plcs = [], onLinkPlc }) => {
  const { pageProtectionsOn } = useQuizRuleGates();
  const { t } = useTranslation();
  const [classes] = useState(() => assignedRosters(assignment, rosters));
  const [initialRules] = useState<VideoAssignRules>(() =>
    videoRulesFromAssignment(assignment)
  );
  const [rules, setRules] = useState<VideoAssignRules>(initialRules);
  const [sharing, setSharing] = useState<SharingStepValue>({
    plcMode: false,
    plcId: '',
  });
  const linkable = !!onLinkPlc && !assignment.plc && plcs.length > 0;
  const linkedPlc = assignment.plc
    ? (plcs.find((p) => p.id === assignment.plc?.id) ?? null)
    : null;
  const plcToLink = linkable
    ? sharing.plcMode
      ? resolveSharingPlc(sharing, plcs)
      : null
    : linkedPlc;
  const plcMissing = linkable && sharing.plcMode && !plcToLink;

  const periodRows = assignment.periodAccess ?? {};
  const hasRows = !!assignment.accessMode && Object.keys(periodRows).length > 0;
  const perPeriod = hasRows && assignment.accessMode === 'assignment';
  const manualStart =
    assignment.accessMode === 'assessment' &&
    Object.keys(periodRows).length > 0 &&
    assignment.openAt == null &&
    assignment.closeAt == null &&
    assignment.dueAt == null;
  const [baseline] = useState(() => {
    const value = storedWhenAvailability(
      assignment,
      classes.map((r) => r.id),
      undefined
    );
    return { value, resolved: resolveAvailability(value, classes, undefined) };
  });
  const [availability, setAvailability] = useState<AssignAvailability>(
    baseline.value
  );
  const backwards = closesWhenEnded(availability, classes.length)
    ? false
    : classes.length > 1 && availability.byRoster
      ? classes.some((r) =>
          closesBeforeOpens(specForRoster(availability, r.id), [r], undefined)
        )
      : closesBeforeOpens(availability.all, classes, undefined);

  const windowFields = (): VideoAssignmentSettingsPatch => {
    if (manualStart) return {};
    const resolved = resolveAvailability(availability, classes, undefined);
    const changed = untouchedClassDrop(baseline, resolved, availability)
      ? {}
      : changedWindow(baseline.resolved, resolved);
    let edit: VideoAssignmentSettingsPatch;
    if (hasRows) {
      const rowEdits =
        perPeriod && resolved.periodPlan
          ? periodAccessWindowEdits(periodRows, baseline.resolved, resolved)
          : singleClassRowEdits(changed);
      edit =
        Object.keys(rowEdits).length > 0 ? { periodAccessEdits: rowEdits } : {};
    } else {
      edit = {
        ...('openAt' in changed ? { openAt: changed.openAt ?? null } : {}),
        ...('closeAt' in changed ? { closeAt: changed.closeAt ?? null } : {}),
      };
    }
    if (!('dueAt' in changed) && !('dueAtByRosterId' in changed)) return edit;
    const perClass = resolved.dueAtByRosterId;
    const dueAt = perClass ? earliestDueAt(perClass) : (resolved.dueAt ?? null);
    return {
      ...edit,
      dueAt,
      sessionOptionEdits: { dueAt, dueAtHasTime: dueAt != null },
      ...(perClass || assignment.dueAtByRosterId
        ? {
            dueAtByRosterId: perClass,
            dueAtByClassId: perClass
              ? dueAtByClassIdFromRosters(perClass, classes)
              : undefined,
          }
        : {}),
    };
  };

  const singleClassRowEdits = (
    changed: ReturnType<typeof changedWindow>
  ): PeriodAccessWindowEdits => {
    const edit: PeriodAccessWindowEdits[string] = {};
    if ('openAt' in changed) edit.openAt = changed.openAt ?? null;
    if ('closeAt' in changed) edit.closeAt = changed.closeAt ?? null;
    if (Object.keys(edit).length === 0) return {};
    const ids = new Set(classes.map((r) => r.id));
    return Object.fromEntries(
      Object.entries(periodRows)
        .filter(
          ([, row]) =>
            ids.size === 0 || (!!row.rosterId && ids.has(row.rosterId))
        )
        .map(([key]) => [key, edit])
    );
  };

  const handleSave = async () => {
    const window = windowFields();
    const rulePatch = videoRulesPatch(assignment, initialRules, rules);
    const patch: VideoAssignmentSettingsPatch = {
      ...window,
      ...rulePatch,
      ...(window.sessionOptionEdits || rulePatch.sessionOptionEdits
        ? {
            sessionOptionEdits: {
              ...rulePatch.sessionOptionEdits,
              ...window.sessionOptionEdits,
            },
          }
        : {}),
    };
    try {
      if (Object.keys(patch).length > 0) await onSave(patch);
      if (plcToLink && onLinkPlc) await onLinkPlc(plcToLink);
      onClose();
    } catch (err) {
      if (import.meta.env.DEV)
        console.error('[VideoAssignmentSettingsModal] save failed:', err);
    }
  };

  const ctx = { kind: 'work' as const };
  const whenStep: AssignStepDef = {
    id: 'when',
    title: getAssignStepTitle('when', 'video', ctx),
    value: formatWhenValue(
      { mode: manualStart ? 'manual' : 'scheduled', availability },
      {
        variant: 'when',
        rosterCount: classes.length,
        manualAvailable: manualStart,
        t,
      }
    ),
    body: manualStart ? (
      <p className="flex items-center gap-2 text-sm font-medium text-slate-700">
        <Pause className="h-4 w-4 shrink-0 text-brand-blue-primary" />
        {t('assignWhen.manualState', {
          defaultValue: 'Starts paused. You start and pause each class.',
        })}
      </p>
    ) : (
      <AssignWhenStep
        value={{ mode: 'scheduled', availability }}
        onChange={(next) => setAvailability(next.availability)}
        variant="when"
        rosters={classes}
        sharedOpens={!perPeriod}
        perClass={perPeriod}
      />
    ),
  };

  const sharingSteps: AssignStepDef[] =
    onLinkPlc && assignment.plc
      ? [
          {
            id: 'sharing',
            title: getAssignStepTitle('sharing', 'video', ctx),
            value: `Shared with ${assignment.plc.name}`,
            body: (
              <span className="text-sm font-bold text-brand-blue-dark truncate">
                {t('assignmentsHub.detail.sharingWithPlc', {
                  defaultValue: 'Sharing results with {{plc}}',
                  plc: assignment.plc.name,
                })}
              </span>
            ),
          },
        ]
      : linkable
        ? [
            {
              id: 'sharing',
              title: getAssignStepTitle('sharing', 'video', ctx),
              value: formatSharingValue(sharing, { plcs }),
              body: (
                <SharingStep
                  value={sharing}
                  onChange={setSharing}
                  plcs={plcs}
                />
              ),
            },
          ]
        : [];

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      title={assignment.activityTitle}
      steps={[
        whenStep,
        ...videoRuleStepDefs({
          value: rules,
          onChange: setRules,
          pageProtectionsOn,
        }),
        ...sharingSteps,
      ]}
      submitLabel="Save"
      submitIcon={Save}
      onSubmit={handleSave}
      disabled={backwards || plcMissing}
      disabledReason={
        backwards
          ? t('assignAvailability.closesBeforeOpens', 'Closes before it opens.')
          : plcMissing
            ? 'Pick a PLC to share with'
            : undefined
      }
    />
  );
};
