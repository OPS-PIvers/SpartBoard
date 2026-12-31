import type {
  AccessMode,
  ClassRoster,
  PeriodAccess,
  WritingAssignmentSession,
  PeriodAccessSessionFields,
  AssignmentTargetingFields,
} from '@/types';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import type { AssignTargetingValue } from '@/utils/studentTargetRef';
import {
  expandMixedTargeting,
  type AssignClassesValue,
} from '@/utils/assignTargets';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import type { WritingRulesValue } from '@/components/common/library/assignStepper/writingAssignValues';

export interface AssignWritingInput
  extends
    Pick<
      WritingAssignmentSession,
      | 'itemId'
      | 'allowPaste'
      | 'recordingNotice'
      | 'studentCanViewRecord'
      | 'spellCheck'
      | 'readAloudAll'
      | 'timeLimitMinutes'
    >,
    Pick<PeriodAccessSessionFields, 'accessMode' | 'periodAccess' | 'dueLocks'>,
    Pick<AssignmentTargetingFields, 'targetGroupIds' | 'overridesBySourcedId'> {
  classIds: string[];
  periodNames: string[];
  rosterIds: string[];
  openAt: number | null;
  closeAt: number | null;
  dueAt: number | null;
  dueAtByClassId?: Record<string, number>;
  tabWarningsEnabled: boolean;
  focusLevel?: 'lock';
  blockPrint?: boolean;
  requireSchoolProfile?: boolean;
}

export interface WritingAssignSettings extends Omit<
  WritingRulesValue,
  'readAloudAll'
> {
  readAloudAll?: boolean;
  tabWarningsEnabled: boolean;
  focusLevel?: 'lock';
  blockPrint: boolean;
  requireSchoolProfile?: boolean;
}

export interface WritingAssignSubmission {
  input: AssignWritingInput;
  rosterIds: string[];
  expandedTargeting: AssignTargetingValue;
  studentTargetClassIds: string[];
}

export function buildWritingAssignSubmission(args: {
  itemId: string;
  rosters: ClassRoster[];
  classes: AssignClassesValue;
  targeting: AssignTargetingValue;
  dueAtByRosterId?: Record<string, number>;
  settings: WritingAssignSettings;
  periodGate?: {
    accessMode: AccessMode;
    periodAccess: Record<string, PeriodAccess>;
  };
}): WritingAssignSubmission {
  const visible = new Set(
    args.rosters.filter((r) => !r.loadError).map((r) => r.id)
  );
  const rosterIds = args.classes.classIds.filter((id) => visible.has(id));
  const selected = args.rosters.filter((r) => rosterIds.includes(r.id));
  const gate = args.periodGate;
  const targeting =
    gate?.accessMode === 'assessment'
      ? { ...args.targeting, openAt: undefined, closeAt: undefined }
      : args.targeting;
  const mixed = expandMixedTargeting(
    targeting,
    { ...args.classes, classIds: rosterIds },
    args.rosters
  );
  const expanded = mixed.targeting;
  const manualDue = args.targeting.dueAt ?? null;
  const dueLocks =
    gate?.accessMode === 'assessment' && manualDue != null
      ? args.targeting.closeAt === manualDue
      : undefined;
  const derived = deriveSessionTargetsFromRosters(selected);
  const perClass =
    args.dueAtByRosterId && Object.keys(args.dueAtByRosterId).length > 0
      ? dueAtByClassIdFromRosters(args.dueAtByRosterId, selected)
      : undefined;
  const s = args.settings;
  return {
    rosterIds,
    expandedTargeting: expanded,
    studentTargetClassIds: mixed.studentTargetClassIds,
    input: {
      itemId: args.itemId,
      classIds: derived.classIds,
      periodNames: derived.periodNames,
      rosterIds: derived.rosterIds,
      openAt: expanded.openAt ?? null,
      closeAt: expanded.closeAt ?? null,
      dueAt: expanded.dueAt ?? null,
      ...(perClass && Object.keys(perClass).length > 0
        ? { dueAtByClassId: perClass }
        : {}),
      allowPaste: s.allowPaste,
      recordingNotice: s.recordingNotice,
      studentCanViewRecord: s.studentCanViewRecord,
      spellCheck: s.spellCheck,
      ...(s.readAloudAll ? { readAloudAll: true } : {}),
      ...(s.timeLimitMinutes ? { timeLimitMinutes: s.timeLimitMinutes } : {}),
      tabWarningsEnabled: s.tabWarningsEnabled,
      ...(s.focusLevel === 'lock' ? { focusLevel: 'lock' as const } : {}),
      ...(s.blockPrint ? { blockPrint: true } : {}),
      ...(s.requireSchoolProfile ? { requireSchoolProfile: true } : {}),
      ...(expanded.targetGroupIds.length > 0
        ? { targetGroupIds: expanded.targetGroupIds }
        : {}),
      ...(Object.keys(expanded.overridesByKey).length > 0
        ? { overridesBySourcedId: expanded.overridesByKey }
        : {}),
      ...(gate
        ? { accessMode: gate.accessMode, periodAccess: gate.periodAccess }
        : {}),
      ...(dueLocks !== undefined ? { dueLocks } : {}),
    },
  };
}
