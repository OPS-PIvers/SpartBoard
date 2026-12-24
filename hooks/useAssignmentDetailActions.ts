import { useCallback } from 'react';
import {
  doc,
  writeBatch,
  arrayUnion,
  deleteField,
  FieldPath,
  getDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { StudentOverride, StudentTargetRef } from '@/types';
import {
  useSetAssignmentTargets,
  type SkipReason,
} from './useSetAssignmentTargets';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  hasStudentPointers,
  studentTargetRefKey,
  type AssignTargetingValue,
  type ClassTargetingContext,
} from '@/utils/studentTargetRef';
import {
  buildMixedTargetsPayload,
  type MixedTargeting,
} from '@/utils/assignTargets';
import {
  movedTimes,
  type PeriodAccessWindowEdits,
} from '@/utils/assignAvailability';
import type {
  AssignmentKind,
  UnifiedAssignmentRow,
} from '@/components/assignmentsHub/useUnifiedAssignments';
import {
  endWritingSession,
  updateWritingSession,
  type UpdateWritingSessionInput,
} from './useWritingAssignmentSessions';

const ASSIGNMENT_COLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'quiz_assignments',
  'video-activity': 'video_activity_assignments',
  'guided-learning': 'guided_learning_assignments',
  'mini-app': 'miniapp_assignments',
  flashcards: 'flashcard_assignments',
  writing: 'writing_assignment_records',
  'activity-wall': 'activity_wall_assignments',
};

const SESSION_COLLECTION_BY_KIND: Record<AssignmentKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  'mini-app': 'mini_app_sessions',
  flashcards: 'flashcard_sessions',
  writing: 'writing_assignment_sessions',
  'activity-wall': 'activity_wall_sessions',
};

export interface SaveAssignmentEditResult {
  skipped: { ref: StudentTargetRef; reason: SkipReason }[];
  skippedExclusions: { ref: StudentTargetRef; reason: SkipReason }[];
}

export interface UseAssignmentDetailActionsResult {
  toTargetingValue: (row: UnifiedAssignmentRow) => AssignTargetingValue;
  saveEdit: (
    row: UnifiedAssignmentRow,
    userId: string,
    next: AssignTargetingValue,
    classContext?: ClassTargetingContext,
    mixed?: MixedTargetingEdit,
    rowEdits?: PeriodAccessWindowEdits,
    classDues?: Record<string, number> | null
  ) => Promise<SaveAssignmentEditResult>;
  closeNow: (
    row: UnifiedAssignmentRow,
    userId: string,
    classContext?: ClassTargetingContext
  ) => Promise<void>;
}

export function assignmentRowToTargetingValue(
  row: UnifiedAssignmentRow
): AssignTargetingValue {
  const overridesByKey: Record<string, StudentOverride> = {};
  for (const [key, override] of Object.entries(
    row.overridesBySourcedId ?? {}
  )) {
    overridesByKey[key] = override;
  }
  return {
    targetMode: row.targetMode,
    targetStudents: row.targetStudents ?? [],
    targetGroupIds: [],
    overridesByKey,
    excludedStudents: row.excludedTargets ?? [],
    openAt: row.openAt ?? undefined,
    closeAt: row.closeAt ?? undefined,
    dueAt: row.dueAt ?? undefined,
  };
}

export function dueLockRowCaps(
  row: Pick<UnifiedAssignmentRow, 'dueLocks' | 'dueAt' | 'periodAccess'>,
  window: { dueAt?: number | null }
): Record<string, { closeAt: number | null }> | null {
  if (!row.dueLocks || !('dueAt' in window) || row.dueAt == null) return null;
  const next = window.dueAt ?? null;
  if (next === row.dueAt) return null;
  const caps = Object.fromEntries(
    Object.entries(row.periodAccess ?? {})
      .filter(([, access]) => access.closeAt === row.dueAt)
      .map(([key]) => [key, { closeAt: next }])
  );
  return Object.keys(caps).length > 0 ? caps : null;
}

function rowsToWrite(
  caps: PeriodAccessWindowEdits | null,
  edits: PeriodAccessWindowEdits | undefined
): PeriodAccessWindowEdits | null {
  const out: PeriodAccessWindowEdits = { ...caps };
  for (const [key, edit] of Object.entries(edits ?? {}))
    out[key] = { ...out[key], ...edit };
  return Object.keys(out).length > 0 ? out : null;
}

function movedDues(
  stored: unknown,
  was: number | null | undefined,
  next: number | null
): Record<string, unknown> | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const moved = Object.entries(
    movedTimes(stored as Record<string, number>, was, next)
  );
  return moved.length > 0
    ? Object.fromEntries(moved.map(([key, at]) => [key, at ?? deleteField()]))
    : null;
}

export interface MixedTargetingEdit {
  previousClassIds: string[];
  current: MixedTargeting;
}

export function useAssignmentDetailActions(): UseAssignmentDetailActionsResult {
  const { setAssignmentTargets } = useSetAssignmentTargets();

  const saveEdit = useCallback(
    async (
      row: UnifiedAssignmentRow,
      userId: string,
      next: AssignTargetingValue,
      classContext?: ClassTargetingContext,
      mixed?: MixedTargetingEdit,
      rowEdits?: PeriodAccessWindowEdits,
      classDues?: Record<string, number> | null
    ): Promise<SaveAssignmentEditResult> => {
      if (row.kind === 'activity-wall')
        throw new Error('Activity Walls change classes through Assign.');
      const previous = assignmentRowToTargetingValue(row);
      const effective = mixed
        ? mixed.current.targeting
        : classContext
          ? expandClassTargeting(next, classContext, {
              useRosterDefaults: false,
            })
          : next;
      const payload = mixed
        ? buildMixedTargetsPayload(
            {
              targeting: previous,
              studentTargetClassIds: mixed.previousClassIds,
            },
            mixed.current
          )
        : buildSetAssignmentTargetsPayload(previous, effective);

      const hasExistingPointers = hasStudentPointers({
        targetStudents: previous.targetStudents,
        excludedTargets: previous.excludedStudents,
      });
      const pointerWindow =
        classDues === undefined
          ? payload.window
          : { ...payload.window, dueAt: null };
      const callCf = payloadRequiresCall(
        { ...payload, window: pointerWindow },
        hasExistingPointers
      );

      let skipped: SaveAssignmentEditResult['skipped'] = [];
      let skippedExclusions: SaveAssignmentEditResult['skipped'] = [];
      if (callCf) {
        const result = await setAssignmentTargets({
          assignmentId: row.id,
          kind: row.kind,
          sessionId: row.sessionId,
          targetMode: payload.targetMode,
          add: payload.add,
          remove: payload.remove,
          overridesBySourcedId: payload.overridesBySourcedId,
          ...(payload.excludedTargets
            ? { excludedTargets: payload.excludedTargets }
            : {}),
          ...(payload.studentTargetClassIds
            ? { studentTargetClassIds: payload.studentTargetClassIds }
            : {}),
          window: pointerWindow,
        });
        skipped = result.skipped;
        skippedExclusions = result.skippedExclusions ?? [];
      }

      const unskippedKeys = new Set(
        (payload.unskipped ?? []).map(studentTargetRefKey)
      );
      const deTargeted = payload.remove.filter(
        (ref) => !unskippedKeys.has(studentTargetRefKey(ref))
      );
      const rowCaps = rowsToWrite(
        dueLockRowCaps(row, payload.window),
        rowEdits
      );

      if (row.kind === 'writing') {
        const window: UpdateWritingSessionInput['window'] = {};
        if ('openAt' in payload.window)
          window.openAt = effective.openAt ?? null;
        if ('closeAt' in payload.window)
          window.closeAt = effective.closeAt ?? null;
        if ('dueAt' in payload.window) window.dueAt = effective.dueAt ?? null;
        if (classDues !== undefined) window.dueAtByClassId = classDues;
        const overrides: Record<string, StudentOverride | null> = {};
        for (const key of new Set([
          ...Object.keys(previous.overridesByKey),
          ...Object.keys(effective.overridesByKey),
        ]))
          overrides[key] = effective.overridesByKey[key] ?? null;
        await updateWritingSession({
          sessionId: row.sessionId,
          window,
          ...(rowCaps ? { periodAccess: rowCaps } : {}),
          record: {
            targetGroupIds: effective.targetGroupIds,
            overrides,
            ...(payload.excludedTargets
              ? { excludedTargets: payload.excludedTargets }
              : {}),
            ...(callCf ? { targetSkippedCount: skipped.length } : {}),
            ...(deTargeted.length > 0
              ? { removedStudentRefs: deTargeted }
              : {}),
          },
        });
        return { skipped, skippedExclusions };
      }

      const assignmentRef = doc(
        db,
        'users',
        userId,
        ASSIGNMENT_COLLECTION_BY_KIND[row.kind],
        row.id
      );
      const sessionRef = doc(
        db,
        SESSION_COLLECTION_BY_KIND[row.kind],
        row.sessionId
      );

      const assignmentPatch: Record<string, unknown> = {
        updatedAt: Date.now(),
        targetGroupIds: effective.targetGroupIds,
      };
      const overrideKeys = new Set([
        ...Object.keys(previous.overridesByKey),
        ...Object.keys(effective.overridesByKey),
      ]);
      const overrideFields = [...overrideKeys].flatMap((key) => [
        new FieldPath('overridesBySourcedId', key),
        key in effective.overridesByKey
          ? effective.overridesByKey[key]
          : deleteField(),
      ]);
      if (payload.excludedTargets) {
        assignmentPatch.excludedTargets = payload.excludedTargets;
      }
      if (callCf) assignmentPatch.targetSkippedCount = skipped.length;
      if ('openAt' in payload.window)
        assignmentPatch.openAt = effective.openAt ?? null;
      if ('closeAt' in payload.window)
        assignmentPatch.closeAt = effective.closeAt ?? null;
      if ('dueAt' in payload.window)
        assignmentPatch.dueAt = effective.dueAt ?? null;
      if (deTargeted.length > 0) {
        assignmentPatch.removedStudentRefs = arrayUnion(...deTargeted);
      }

      const sessionPatch: Record<string, unknown> = {};
      if ('openAt' in payload.window)
        sessionPatch.openAt = effective.openAt ?? null;
      if ('closeAt' in payload.window)
        sessionPatch.closeAt = effective.closeAt ?? null;
      if ('dueAt' in payload.window)
        sessionPatch.dueAt = effective.dueAt ?? null;
      if (rowCaps) {
        sessionPatch.periodAccess = rowCaps;
        assignmentPatch.periodAccess = rowCaps;
      }

      if ('dueAt' in payload.window) {
        const next = effective.dueAt ?? null;
        const [session, assignment] = await Promise.all([
          getDoc(sessionRef),
          getDoc(assignmentRef),
        ]);
        const byClass = movedDues(
          session.data()?.dueAtByClassId,
          row.dueAt,
          next
        );
        const byRoster = movedDues(
          assignment.data()?.dueAtByRosterId,
          row.dueAt,
          next
        );
        if (byClass) sessionPatch.dueAtByClassId = byClass;
        if (byRoster) assignmentPatch.dueAtByRosterId = byRoster;
        if (row.kind === 'video-activity') {
          const options = { dueAt: next, dueAtHasTime: next != null };
          sessionPatch.sessionOptions = options;
          assignmentPatch.sessionOptions = options;
        }
      }

      const batch = writeBatch(db);
      batch.set(assignmentRef, assignmentPatch, { merge: true });
      if (overrideFields.length > 0) {
        const [first, firstValue, ...rest] = overrideFields;
        batch.update(assignmentRef, first as FieldPath, firstValue, ...rest);
      }
      if (Object.keys(sessionPatch).length > 0) {
        batch.set(sessionRef, sessionPatch, { merge: true });
      }
      await batch.commit();

      return { skipped, skippedExclusions };
    },
    [setAssignmentTargets]
  );

  const closeNow = useCallback(
    async (
      row: UnifiedAssignmentRow,
      userId: string,
      classContext?: ClassTargetingContext
    ): Promise<void> => {
      if (row.kind === 'writing') {
        await endWritingSession(row.sessionId);
        return;
      }
      const current = assignmentRowToTargetingValue(row);
      await saveEdit(
        row,
        userId,
        { ...current, closeAt: Date.now() },
        classContext
      );
    },
    [saveEdit]
  );

  return {
    toTargetingValue: assignmentRowToTargetingValue,
    saveEdit,
    closeNow,
  };
}

export { studentTargetRefKey };
