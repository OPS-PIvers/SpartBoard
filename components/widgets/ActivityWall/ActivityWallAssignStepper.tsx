// Activity Wall's assign dialog on the shared stepper: one wall or a wall per class, Classes, Wall rules.
import React, { useState } from 'react';
import { LayoutGrid, Rows3 } from 'lucide-react';
import type {
  ActivityWallAssignMode,
  ActivityWallAssignment,
  ActivityWallLibraryEntry,
  ClassRoster,
} from '@/types';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import { AssignTopSwitch } from '@/components/common/library/assignStepper/AssignTopSwitch';
import type { AssignTopSwitchOption } from '@/components/common/library/assignStepper/AssignTopSwitch';
import type { AssignStepDef } from '@/components/common/library/assignStepper/assignSteps';
import { ClassChecklist } from '@/components/common/library/assignStepper/ClassChecklist';
import {
  ALREADY_ASSIGNED_REASON,
  useAssignOpenCheck,
} from '@/components/common/library/assignStepper/assignOpenCheck';
import {
  formatClassesValue,
  type AssignClassesValue,
} from '@/components/common/library/assignStepper/assignClassesValue';
import type { OpenAssignmentInput } from '@/utils/openAssignmentClasses';
import { ToggleRow } from '@/components/common/ToggleRow';

const WIDGET = 'activity-wall';

const WALL_MODE_OPTIONS: AssignTopSwitchOption<ActivityWallAssignMode>[] = [
  {
    value: 'shared',
    label: 'One wall for all classes',
    icon: LayoutGrid,
  },
  {
    value: 'per-class',
    label: 'A wall for each class',
    icon: Rows3,
  },
];

/** Wall settings the dialog sets on the wall itself. */
export type WallRules = Pick<
  ActivityWallLibraryEntry,
  'moderationEnabled' | 'showNames' | 'studentsCanSeePosts'
>;

export interface WallAssignChoices {
  mode: ActivityWallAssignMode;
  rosterIds: string[];
  rules: WallRules;
}

/** This wall's assignments as the open-class check reads them; only a shared wall takes more classes. */
const wallOpenInputs = (
  assignments: readonly ActivityWallAssignment[],
  mode: ActivityWallAssignMode
): OpenAssignmentInput[] =>
  assignments.map((a) => ({
    id: a.id,
    live: a.status === 'active',
    createdAt: a.createdAt,
    rosterIds: a.rosterIds,
    canAddClasses: mode === 'shared' && a.wallMode === 'shared',
  }));

const rulesValue = (rules: WallRules): string => {
  const on = [
    rules.moderationEnabled ? 'Moderation' : null,
    rules.showNames ? 'Names shown' : null,
    rules.studentsCanSeePosts === false ? 'Posts hidden' : null,
  ].filter((part): part is string => !!part);
  return on.length > 0 ? on.join(' · ') : 'Posts show at once';
};

export interface ActivityWallAssignStepperProps {
  entry: ActivityWallLibraryEntry;
  rosters: ClassRoster[];
  /** This wall's assignments, to lock classes that already have it open. */
  assignments: readonly ActivityWallAssignment[];
  onSubmit: (choices: WallAssignChoices) => Promise<void>;
  onAddToOpen: (assignmentId: string, rosterIds: string[]) => Promise<void>;
  /** Opens a live assignment's wall to edit, from the live-class choice. */
  onEditOpen?: (assignmentId: string) => void;
  onClose: () => void;
}

export const ActivityWallAssignStepper: React.FC<
  ActivityWallAssignStepperProps
> = ({
  entry,
  rosters,
  assignments,
  onSubmit,
  onAddToOpen,
  onEditOpen,
  onClose,
}) => {
  const [mode, setMode] = useState<ActivityWallAssignMode>('shared');
  const [classes, setClasses] = useState<AssignClassesValue>({
    classIds: [],
    studentsByClass: {},
  });
  const [rules, setRules] = useState<WallRules>({
    moderationEnabled: entry.moderationEnabled,
    showNames: entry.showNames ?? false,
    studentsCanSeePosts: entry.studentsCanSeePosts ?? true,
  });
  const usable = rosters.filter((r) => !r.loadError);
  const openCheck = useAssignOpenCheck(
    wallOpenInputs(assignments, mode),
    usable,
    classes,
    undefined,
    { onEdit: onEditOpen, noun: 'wall', editLabel: 'Edit wall' }
  );
  const noClasses = openCheck.classIds.length === 0;

  const steps: AssignStepDef[] = [
    {
      id: 'classes',
      title: 'Classes',
      value: formatClassesValue(classes, rosters),
      body: (
        <ClassChecklist
          rosters={rosters}
          value={classes}
          onChange={setClasses}
          open={openCheck.checklist}
          anchor={tourTypeAttr('activity-wall.assign-class-picker', WIDGET)}
          rowAnchor={(_classId, rowIndex) =>
            tourFieldAttr(
              'activity-wall.assign-class-row',
              WIDGET,
              `row-${rowIndex + 1}`
            )
          }
        />
      ),
    },
    {
      id: 'wall',
      title: 'Wall rules',
      value: rulesValue(rules),
      body: (
        <div className="divide-y divide-slate-200/70">
          <ToggleRow
            className="py-2.5"
            labelClassName="text-sm font-semibold text-slate-700"
            label="Require moderation"
            hint="Posts wait for your approval before anyone sees them."
            checked={rules.moderationEnabled}
            onChange={(next) =>
              setRules((r) => ({ ...r, moderationEnabled: next }))
            }
            anchor={tourTypeAttr('activity-wall.assign-moderation', WIDGET)}
          />
          <ToggleRow
            className="py-2.5"
            labelClassName="text-sm font-semibold text-slate-700"
            label="Show names"
            checked={rules.showNames === true}
            onChange={(next) => setRules((r) => ({ ...r, showNames: next }))}
            anchor={tourTypeAttr('activity-wall.assign-show-names', WIDGET)}
          />
          <ToggleRow
            className="py-2.5"
            labelClassName="text-sm font-semibold text-slate-700"
            label="Students can see posts"
            hint="Turn off to hide everyone's posts until you reveal the wall."
            checked={rules.studentsCanSeePosts !== false}
            onChange={(next) =>
              setRules((r) => ({ ...r, studentsCanSeePosts: next }))
            }
            anchor={tourTypeAttr('activity-wall.assign-student-view', WIDGET)}
          />
        </div>
      ),
    },
  ];

  return (
    <AssignStepper
      isOpen
      onClose={onClose}
      title={entry.title || 'Untitled wall'}
      topSwitch={
        <AssignTopSwitch
          value={mode}
          onChange={setMode}
          options={WALL_MODE_OPTIONS}
          ariaLabel="Walls"
          anchor={tourTypeAttr('activity-wall.assign-mode-switch', WIDGET)}
        />
      }
      steps={steps}
      submitLabel="Assign"
      joining={openCheck.joining}
      liveAlert={openCheck.liveAlert}
      disabled={openCheck.pickedOpen || noClasses}
      disabledReason={
        openCheck.pickedOpen
          ? ALREADY_ASSIGNED_REASON
          : noClasses
            ? 'Select at least one class.'
            : undefined
      }
      onSubmit={() => {
        if (openCheck.joinTarget)
          return onAddToOpen(openCheck.joinTarget.id, openCheck.classIds);
        return onSubmit({ mode, rosterIds: openCheck.classIds, rules });
      }}
    />
  );
};
