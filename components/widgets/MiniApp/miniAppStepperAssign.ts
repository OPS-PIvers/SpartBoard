import type { AssignmentAudience, ClassRoster } from '@/types';
import type { AssignClassesValue } from '@/components/common/library/assignStepper/assignClassesValue';
import type { AssignWhenValue } from '@/components/common/library/assignStepper/assignWhenValue';
import type { AssignKind } from '@/components/common/library/assignStepper/assignSteps';
import {
  applyWhen,
  type AvailabilityStudent,
  type BellWindowFn,
} from '@/utils/assignAvailability';
import { buildPeriodGate } from '@/utils/periodPlan';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import {
  buildMixedTargetsPayload,
  expandMixedTargeting,
} from '@/utils/assignTargets';
import type {
  AssignTargetingValue,
  SetAssignmentTargetsPayload,
} from '@/utils/studentTargetRef';

export interface MiniAppStepperChoices {
  kind: AssignKind;
  classes: AssignClassesValue;
  when: AssignWhenValue;
  targeting: AssignTargetingValue;
  audience?: AssignmentAudience;
  students?: readonly AvailabilityStudent[];
}

export interface MiniAppStepperAssignPlan {
  selectedRosters: ClassRoster[];
  targeting: AssignTargetingValue;
  periodGate: ReturnType<typeof buildPeriodGate>;
  payload: SetAssignmentTargetsPayload;
  dueAtByClassId?: Record<string, number>;
}

export function planMiniAppStepperAssign(
  choices: MiniAppStepperChoices,
  {
    rosters,
    bellWindow,
    now = new Date(),
  }: {
    rosters: ClassRoster[];
    bellWindow: BellWindowFn | undefined;
    now?: Date;
  }
): MiniAppStepperAssignPlan {
  const { kind, classes, when, targeting } = choices;
  const picked = new Set(classes.classIds);
  const selectedRosters = rosters.filter(
    (r) => picked.has(r.id) && !r.loadError
  );
  const { targeting: saved, dueAtByRosterId } = applyWhen(
    { ...targeting, availability: when.availability, workKind: kind },
    {
      mode: when.mode,
      manualAvailable: choices.audience !== 'staff',
      rosters: selectedRosters,
      bellWindow,
      workKind: { default: kind, locked: true },
      now,
      students: choices.students,
    }
  );
  const periodGate = buildPeriodGate({
    plan: saved.periodPlan,
    rosters: selectedRosters,
    sharedWindow: saved,
    bellWindow,
    manualStart: when.mode === 'manual' && kind === 'work',
  });
  const mixed = expandMixedTargeting(
    saved,
    {
      classIds: selectedRosters.map((r) => r.id),
      studentsByClass: classes.studentsByClass,
    },
    rosters
  );
  const payload = buildMixedTargetsPayload(
    undefined,
    periodGate
      ? {
          ...mixed,
          targeting: {
            ...mixed.targeting,
            openAt: undefined,
            closeAt: undefined,
          },
        }
      : mixed
  );
  const dueAtByClassId = dueAtByRosterId
    ? dueAtByClassIdFromRosters(dueAtByRosterId, selectedRosters)
    : {};
  return {
    selectedRosters,
    targeting: mixed.targeting,
    periodGate,
    payload,
    ...(Object.keys(dueAtByClassId).length > 0 ? { dueAtByClassId } : {}),
  };
}
