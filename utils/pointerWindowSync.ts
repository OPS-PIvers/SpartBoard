import {
  deleteField,
  doc,
  FieldPath,
  getDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { StudentOverride, StudentTargetRef } from '@/types';
import type {
  AssignmentTargetKind,
  SetAssignmentTargetsCallResult,
  UseSetAssignmentTargetsResult,
} from '@/hooks/useSetAssignmentTargets';
import {
  hasStudentPointers,
  studentTargetRefKey,
} from '@/utils/studentTargetRef';

export interface StaleWindowRule {
  closeAt: 'all' | 'expired' | 'keep';
  futureOpenAt: boolean;
}

export interface PointerWindowRow {
  targetMode?: 'class' | 'students';
  targetStudents?: StudentTargetRef[] | null;
  excludedTargets?: StudentTargetRef[] | null;
  overridesBySourcedId?: Record<string, StudentOverride>;
  sessionId?: string;
}

export function staleWindowOverrides(
  assignment: Pick<PointerWindowRow, 'overridesBySourcedId' | 'targetStudents'>,
  rule: StaleWindowRule,
  now: number
): Record<string, StudentOverride | null> {
  const targeted = new Set(
    (assignment.targetStudents ?? []).map(studentTargetRefKey)
  );
  const out: Record<string, StudentOverride | null> = {};
  for (const [key, override] of Object.entries(
    assignment.overridesBySourcedId ?? {}
  )) {
    if (!targeted.has(key) || !override) continue;
    const next: StudentOverride = { ...override };
    const close = next.closeAt;
    if (
      typeof close === 'number' &&
      (rule.closeAt === 'all' || (rule.closeAt === 'expired' && close <= now))
    )
      delete next.closeAt;
    if (
      rule.futureOpenAt &&
      typeof next.openAt === 'number' &&
      next.openAt > now
    )
      delete next.openAt;
    if (next.closeAt === override.closeAt && next.openAt === override.openAt)
      continue;
    out[key] = Object.keys(next).length > 0 ? next : null;
  }
  return out;
}

export function clearedWindowRule(patch: {
  openAt?: null;
  closeAt?: null;
}): StaleWindowRule {
  return {
    closeAt: 'closeAt' in patch ? 'all' : 'keep',
    futureOpenAt: 'openAt' in patch,
  };
}

let failureHandler: (() => void) | null = null;

export const setPointerWindowSyncFailureHandler = (
  next: (() => void) | null
): void => {
  failureHandler = next;
};

export interface PointerWindowSyncTarget {
  uid: string;
  kind: AssignmentTargetKind;
  assignmentCollection: string;
  assignmentId: string;
  sessionIdOnRow?: boolean;
  fallback?: PointerWindowRow | null;
}

export async function syncPointerWindows(
  setAssignmentTargets: UseSetAssignmentTargetsResult['setAssignmentTargets'],
  target: PointerWindowSyncTarget,
  patch: { openAt?: number | null; closeAt?: number | null } | null,
  rule: StaleWindowRule | null
): Promise<void> {
  try {
    const ref = doc(
      db,
      'users',
      target.uid,
      target.assignmentCollection,
      target.assignmentId
    );
    const stored = (await getDoc(ref)).data() as PointerWindowRow | undefined;
    const row = stored ?? target.fallback ?? undefined;
    if (!row || !hasStudentPointers(row)) return;
    const sessionId = target.sessionIdOnRow
      ? row.sessionId
      : target.assignmentId;
    if (!sessionId) return;
    const stale = rule ? staleWindowOverrides(row, rule, Date.now()) : {};
    if (!patch && Object.keys(stale).length === 0) return;
    const call = (
      overridesBySourcedId: Record<string, StudentOverride | null>,
      window: { openAt?: number | null; closeAt?: number | null }
    ) =>
      setAssignmentTargets({
        assignmentId: target.assignmentId,
        kind: target.kind,
        sessionId,
        targetMode: row.targetMode,
        add: [],
        remove: [],
        overridesBySourcedId,
        window,
      });
    const skippedKeys = (result: SetAssignmentTargetsCallResult | undefined) =>
      new Set(
        (result?.skipped ?? [])
          .filter((s) => s.reason === 'malformed-override')
          .map((s) => studentTargetRefKey(s.ref))
      );
    let missed = skippedKeys(await call(stale, patch ?? {}));
    if (missed.size > 0)
      missed = skippedKeys(
        await call(
          Object.fromEntries([...missed].map((key) => [key, null])),
          {}
        )
      );
    const applied = Object.entries(stale).filter(([key]) => !missed.has(key));
    const fields = applied.flatMap(([key, value]) => [
      new FieldPath('overridesBySourcedId', key),
      value ?? deleteField(),
    ]);
    if (fields.length > 0) {
      const [first, firstValue, ...rest] = fields;
      await updateDoc(ref, first as FieldPath, firstValue, ...rest);
    }
  } catch (err) {
    console.error('Pointer window sync failed', err);
    failureHandler?.();
  }
}
