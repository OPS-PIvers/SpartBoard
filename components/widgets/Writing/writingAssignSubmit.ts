import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  QuestionTargetTag,
  StudentOverride,
  StudentTargetRef,
} from '@/types';
import { buildMixedTargetsPayload } from '@/utils/assignTargets';
import { payloadRequiresCall } from '@/utils/studentTargetRef';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';
import type {
  AssignWritingInput,
  WritingAssignSubmission,
} from '@/utils/writingAssign';
import { isSandboxId } from '@/utils/tourSandbox';

interface SetAssignmentTargetsCallableInput {
  assignmentId: string;
  kind: 'writing';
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
  skipped?: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

export interface WritingAssignSubmitDeps {
  uid: string | undefined;
  assign: (input: AssignWritingInput) => Promise<string>;
  saveStandards: boolean;
  targets: QuestionTargetTag[] | undefined;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

export async function submitWritingAssignment(
  deps: WritingAssignSubmitDeps,
  { input, expandedTargeting, studentTargetClassIds }: WritingAssignSubmission
): Promise<string> {
  const { addToast } = deps;
  const sessionId = await deps.assign(input);
  if (deps.saveStandards && !isSandboxId(sessionId))
    saveAssignedStandards(deps.uid, 'writing', sessionId, deps.targets, (m) =>
      addToast(m, 'error')
    );
  const payload = buildMixedTargetsPayload(undefined, {
    targeting: expandedTargeting,
    studentTargetClassIds,
  });
  if (payloadRequiresCall(payload) && !isSandboxId(sessionId)) {
    try {
      const res = await httpsCallable<
        SetAssignmentTargetsCallableInput,
        SetAssignmentTargetsCallableResult
      >(
        functions,
        'setAssignmentTargetsV1'
      )({ assignmentId: sessionId, kind: 'writing', sessionId, ...payload });
      const skipped = res.data.skipped?.length ?? 0;
      if (skipped > 0)
        addToast(
          skippedTargetsToastMessage(
            skipped,
            res.data.skippedExclusions?.length ?? 0
          ),
          'error'
        );
    } catch {
      addToast(
        'Could not apply individual targeting. Try editing the assignment again.',
        'error'
      );
    }
  }
  return sessionId;
}
