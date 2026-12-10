// The one Guided Learning assign path: session, assignment record and per-student targets.
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  AssignmentAudience,
  AssignmentMode,
  ClassRoster,
  GuidedLearningSet,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import { audienceSessionFields } from '@/utils/staffAudience';
import { dueAtByClassIdFromRosters } from '@/utils/perClassDueDates';
import { buildPeriodGate, DEFAULT_PERIOD_PLAN } from '@/utils/periodPlan';
import {
  buildMixedTargetsPayload,
  expandMixedTargeting,
} from '@/utils/assignTargets';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
  EMPTY_ASSIGN_TARGETING_VALUE,
} from '@/utils/studentTargetRef';
import type { AssignTargetingValue } from '@/components/common/library';
import { isSandboxId } from '@/utils/tourSandbox';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import type { AssignClassesValue } from '@/components/common/library/assignStepper/assignClassesValue';
import type { useGuidedLearningSessionTeacher } from '@/hooks/useGuidedLearningSession';
import type { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import type { AssignPeriodAccessContext } from '@/components/common/library/AssignPeriodAccessSection';
import {
  answerKeysForSteps,
  stepTargetsForSteps,
} from './utils/resultsScoring';

/** Mirrors `functions/src/studentAssignmentTargets.ts`'s input and result. */
interface SetAssignmentTargetsCallableInput {
  assignmentId: string;
  kind: 'guided-learning';
  sessionId: string;
  add: StudentTargetRef[];
  remove: StudentTargetRef[];
  overridesBySourcedId: Record<string, StudentOverride | null>;
  excludedTargets?: StudentTargetRef[];
  window: {
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
  };
  targetMode?: 'class' | 'students';
  studentTargetClassIds?: string[];
}
interface SetAssignmentTargetsCallableResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

export interface GuidedLearningAssignDeps {
  uid: string;
  rosters: ClassRoster[];
  createSession: ReturnType<
    typeof useGuidedLearningSessionTeacher
  >['createSession'];
  createAssignment: ReturnType<
    typeof useGuidedLearningAssignments
  >['createAssignment'];
  assignmentMode: AssignmentMode;
  bellWindow?: AssignPeriodAccessContext['bellWindow'];
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export interface GuidedLearningAssignOptions {
  /** The stepper's Classes value: partly picked classes target only their students. */
  classes?: AssignClassesValue;
  /** The stepper's Manual: one class also gets a closed gate. */
  manualStart?: boolean;
  audience?: AssignmentAudience;
  /** Each class's own due date by roster id. */
  dueAtByRosterId?: Record<string, number>;
  /** The session exists; runs before the assignment record is written. */
  onSessionCreated?: (sessionId: string) => void;
  /** The assignment record was written. */
  onAssigned?: () => void;
}

/** Creates the session and its assignment record; returns the student link and session id. */
export async function assignGuidedLearning(
  deps: GuidedLearningAssignDeps,
  data: GuidedLearningSet,
  source: 'personal' | 'building',
  rosterIds: string[],
  targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE,
  options?: GuidedLearningAssignOptions
): Promise<{ url: string; sessionId: string }> {
  const { rosters, addToast } = deps;
  // Snapshot the checked classes now; later roster edits never reshape it.
  const mixed = options?.classes
    ? expandMixedTargeting(targeting, options.classes, rosters)
    : null;
  const expandedTargeting =
    mixed?.targeting ??
    expandClassTargeting(targeting, {
      rosters,
      selectedRosterIds: rosterIds,
    });
  const selectedRosters = rosters.filter((r) => rosterIds.includes(r.id));
  const derived = deriveSessionTargetsFromRosters(selectedRosters);
  const periodGate = buildPeriodGate({
    plan: targeting.periodPlan ?? DEFAULT_PERIOD_PLAN,
    rosters: selectedRosters,
    sharedWindow: targeting,
    bellWindow: deps.bellWindow,
    manualStart: options?.manualStart,
  });
  const url = await deps.createSession(
    data,
    derived.classIds,
    derived.periodNames,
    derived.rosterIds,
    deps.assignmentMode,
    // Per-period sessions carry each period's window instead of a shared one.
    {
      openAt: periodGate ? undefined : targeting.openAt,
      closeAt: periodGate ? undefined : targeting.closeAt,
      dueAt: targeting.dueAt,
      ...(options?.dueAtByRosterId
        ? {
            dueAtByClassId: dueAtByClassIdFromRosters(
              options.dueAtByRosterId,
              selectedRosters
            ),
          }
        : {}),
    },
    { workKind: targeting.workKind, audience: options?.audience },
    periodGate
  );
  const sessionId = url.split('/').pop() ?? '';
  options?.onSessionCreated?.(sessionId);
  if (!sessionId) return { url, sessionId };
  try {
    await deps.createAssignment({
      sessionId,
      setId: data.id,
      setTitle: data.title,
      source,
      rosterIds: derived.rosterIds,
      assignmentMode: deps.assignmentMode,
      targetGroupIds: expandedTargeting.targetGroupIds,
      overridesBySourcedId: expandedTargeting.overridesByKey,
      openAt: periodGate ? undefined : expandedTargeting.openAt,
      closeAt: periodGate ? undefined : expandedTargeting.closeAt,
      dueAt: expandedTargeting.dueAt,
      ...(periodGate ? { periodGate } : {}),
      ...audienceSessionFields(options?.audience),
      answerKeys: answerKeysForSteps(data.steps),
      stepTargets: stepTargetsForSteps(data.steps),
    });
    // D17: the teacher lands on Assigned with the new row on top.
    options?.onAssigned?.();
  } catch (err) {
    console.warn('[GuidedLearning] Failed to record assignment:', err);
  }
  // Only per-student targeting calls the CF, so a Cloud Functions hiccup can't regress a plain assign.
  const payload = mixed
    ? buildMixedTargetsPayload(undefined, mixed)
    : buildSetAssignmentTargetsPayload(undefined, expandedTargeting);
  if (!isSandboxId(sessionId) && payloadRequiresCall(payload)) {
    try {
      const callable = httpsCallable<
        SetAssignmentTargetsCallableInput,
        SetAssignmentTargetsCallableResult
      >(functions, 'setAssignmentTargetsV1');
      const res = await callable({
        assignmentId: sessionId,
        kind: 'guided-learning',
        sessionId,
        ...payload,
      });
      const skippedCount = res.data.skipped?.length ?? 0;
      if (skippedCount > 0) {
        addToast(
          skippedTargetsToastMessage(
            skippedCount,
            res.data.skippedExclusions?.length ?? 0
          ),
          'error'
        );
        // D3 edit-in-place must also refresh targetSkippedCount on re-assign.
        await updateDoc(
          doc(db, 'users', deps.uid, 'guided_learning_assignments', sessionId),
          { targetSkippedCount: skippedCount }
        );
      }
    } catch (err) {
      console.warn(
        '[GuidedLearning] Failed to apply individual targeting:',
        err
      );
      addToast(
        'Could not apply individual targeting. Try editing the assignment again.',
        'error'
      );
    }
  }
  return { url, sessionId };
}
