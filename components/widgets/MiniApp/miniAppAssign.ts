// The one Mini Apps assign write: session, archive row, per-student targets and tagged standards.
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  AssignmentMode,
  ClassRoster,
  MiniAppAnswerKey,
  MiniAppItem,
  MiniAppSession,
} from '@/types';
import type { CreateMiniAppSessionOptions } from '@/hooks/useMiniAppSession';
import type { CreateMiniAppAssignmentInput } from '@/hooks/useMiniAppAssignments';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import {
  buildSetAssignmentTargetsPayload,
  payloadRequiresCall,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { isSandboxId } from '@/utils/tourSandbox';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';
import type { MiniAppResultsChoice } from '@/utils/miniAppResults';
import type {
  SetAssignmentTargetsParams,
  SetAssignmentTargetsResult,
} from './components/MiniAppAssignModal';

export interface MiniAppAssignDeps {
  uid: string;
  rosters: readonly ClassRoster[];
  createSession: (
    app: MiniAppItem,
    teacherUid: string,
    assignmentName: string,
    options?: CreateMiniAppSessionOptions
  ) => Promise<string>;
  createAssignment: (input: CreateMiniAppAssignmentInput) => Promise<string>;
  setTargetSkippedCount: (assignmentId: string, count: number) => Promise<void>;
  /** The Analysis flag: tagged standards ride the assignment for its rollups. */
  saveStandards: boolean;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export interface MiniAppAssignInput {
  app: MiniAppItem;
  assignmentName: string;
  selectedRosters: readonly ClassRoster[];
  mode: AssignmentMode;
  /** The window and work kind the session saves. */
  targeting: AssignTargetingValue;
  /** The checked classes expanded to students, snapshotted for the archive row and pointers. */
  expandedTargeting: AssignTargetingValue;
  /** Stepper only: its own targets payload. */
  payload?: ReturnType<typeof buildSetAssignmentTargetsPayload>;
  periodGate?: Pick<MiniAppSession, 'accessMode' | 'periodAccess'>;
  dueAtByClassId?: Record<string, number>;
  audience?: CreateMiniAppSessionOptions['audience'];
  results?: MiniAppResultsChoice & { key: MiniAppAnswerKey | null };
  /** Results count as Work when the teacher picked no work kind. */
  resultsWork?: boolean;
  /** Runs once the archive row exists. */
  onAssigned?: () => void;
}

export interface MiniAppAssignResult {
  sessionId: string;
  /** Students the targets call could not reach, by name. */
  skippedNames: string[];
}

export async function assignMiniApp(
  deps: MiniAppAssignDeps,
  input: MiniAppAssignInput
): Promise<MiniAppAssignResult> {
  const { uid, rosters, addToast } = deps;
  const { app, targeting, expandedTargeting, periodGate, results } = input;
  const derived = deriveSessionTargetsFromRosters([...input.selectedRosters]);
  // One UUID for the archive row, the session doc and the pointer key, as Quiz/VA/GL do.
  const generatedAssignmentId = crypto.randomUUID();
  const sessionId = await deps.createSession(app, uid, input.assignmentName, {
    ...(results ? { results } : {}),
    classIds: derived.classIds,
    rosterIds: derived.rosterIds,
    mode: input.mode,
    // Per-period sessions carry each period's window instead of a shared one.
    openAt: periodGate ? null : (targeting.openAt ?? null),
    closeAt: periodGate ? null : (targeting.closeAt ?? null),
    dueAt: targeting.dueAt ?? null,
    ...(input.dueAtByClassId ? { dueAtByClassId: input.dueAtByClassId } : {}),
    ...(targeting.workKind
      ? { workKind: targeting.workKind }
      : results && input.resultsWork
        ? { workKind: 'work' as const }
        : {}),
    assignmentId: generatedAssignmentId,
    ...(periodGate ? { periodGate } : {}),
    ...(input.audience ? { audience: input.audience } : {}),
  });
  if (deps.saveStandards && !isSandboxId(sessionId))
    saveAssignedStandards(uid, 'mini-app', sessionId, app.targets, (message) =>
      addToast(message, 'error')
    );
  // The archive row is best-effort: the session itself still exists.
  let assignmentId: string | null = null;
  try {
    assignmentId = await deps.createAssignment({
      id: generatedAssignmentId,
      sessionId,
      app: { id: app.id, title: app.title },
      assignmentName: input.assignmentName,
      rosterIds: derived.rosterIds,
      mode: input.mode,
      ...(results ? { resultsVersion: 2 as const } : {}),
      targetMode: expandedTargeting.targetMode,
      targetGroupIds: expandedTargeting.targetGroupIds,
      overridesBySourcedId: expandedTargeting.overridesByKey,
      dueAt: expandedTargeting.dueAt ?? null,
      openAt: periodGate ? null : (expandedTargeting.openAt ?? null),
      closeAt: periodGate ? null : (expandedTargeting.closeAt ?? null),
      ...(periodGate ? { periodGate } : {}),
    });
    input.onAssigned?.();
  } catch (archiveErr) {
    console.warn('[MiniAppWidget] Failed to archive assignment', archiveErr);
  }

  // Only individual targeting calls the function; a per-period session's pointers carry no shared window.
  const payload =
    input.payload ??
    buildSetAssignmentTargetsPayload(
      undefined,
      periodGate
        ? { ...expandedTargeting, openAt: undefined, closeAt: undefined }
        : expandedTargeting
    );
  let skippedNames: string[] = [];
  if (
    payloadRequiresCall(payload) &&
    assignmentId &&
    !isSandboxId(assignmentId)
  ) {
    try {
      const setAssignmentTargets = httpsCallable<
        SetAssignmentTargetsParams,
        SetAssignmentTargetsResult
      >(functions, 'setAssignmentTargetsV1');
      const result = await setAssignmentTargets({
        assignmentId,
        kind: 'mini-app',
        sessionId,
        ...payload,
      });
      const skipped = result.data.skipped ?? [];
      if (skipped.length > 0) {
        // A PII-free count on the teacher's own row keeps the "N skipped" marker after this toast.
        try {
          await deps.setTargetSkippedCount(assignmentId, skipped.length);
        } catch (persistErr) {
          console.warn(
            '[MiniAppWidget] Failed to persist targetSkippedCount',
            persistErr
          );
        }
        const nameByKey = new Map<string, string>();
        for (const roster of rosters) {
          for (const student of roster.students) {
            if (student.classLinkSourcedId) {
              nameByKey.set(
                `classlink:${student.classLinkSourcedId}`,
                `${student.firstName} ${student.lastName}`.trim()
              );
            } else if (roster.testClassId && student.email) {
              nameByKey.set(
                `test:${student.email.toLowerCase()}`,
                `${student.firstName} ${student.lastName}`.trim()
              );
            }
          }
        }
        skippedNames = skipped.map(({ ref }) => {
          const key =
            ref.kind === 'classlink'
              ? `classlink:${ref.sourcedId}`
              : `test:${ref.email.toLowerCase()}`;
          return nameByKey.get(key) ?? key;
        });
        addToast(
          skippedTargetsToastMessage(
            skippedNames.length,
            result.data.skippedExclusions?.length ?? 0
          ),
          'error'
        );
      }
    } catch (targetErr) {
      console.error(
        '[MiniAppWidget] Failed to set individual assignment targets',
        targetErr
      );
      addToast(
        'Assignment created, but individual student targeting failed to apply. Edit the assignment to retry.',
        'error'
      );
    }
  }
  return { sessionId, skippedNames };
}
