import { deleteDoc, doc, updateDoc } from 'firebase/firestore';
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
import {
  GL_CONTENT_COLLECTION,
  GL_CONTENT_DOC,
} from '@/utils/guidedLearningSessionContent';
import { GL_SESSIONS_COLLECTION } from '@/utils/studentResultsPublish';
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
  classes?: AssignClassesValue;
  manualStart?: boolean;
  audience?: AssignmentAudience;
  dueAtByRosterId?: Record<string, number>;
  onSessionCreated?: (sessionId: string) => void;
  onAssigned?: () => void;
}

async function discardSession(
  sessionId: string,
  hasContent: boolean
): Promise<void> {
  if (isSandboxId(sessionId)) return;
  try {
    if (hasContent) {
      await deleteDoc(
        doc(
          db,
          GL_SESSIONS_COLLECTION,
          sessionId,
          GL_CONTENT_COLLECTION,
          GL_CONTENT_DOC
        )
      );
    }
    await deleteDoc(doc(db, GL_SESSIONS_COLLECTION, sessionId));
  } catch (err) {
    console.warn('[GuidedLearning] Failed to remove the session:', err);
  }
}

export async function assignGuidedLearning(
  deps: GuidedLearningAssignDeps,
  data: GuidedLearningSet,
  source: 'personal' | 'building',
  rosterIds: string[],
  targeting: AssignTargetingValue = EMPTY_ASSIGN_TARGETING_VALUE,
  options?: GuidedLearningAssignOptions
): Promise<{ url: string; sessionId: string }> {
  const { rosters, addToast } = deps;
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
  } catch (err) {
    console.warn('[GuidedLearning] Failed to record assignment:', err);
    await discardSession(sessionId, !!periodGate?.periodAccess);
    throw err;
  }
  options?.onSessionCreated?.(sessionId);
  options?.onAssigned?.();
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
