import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { QuestionTargetTag } from '@/types';
import { buildMixedTargetsPayload } from '@/utils/assignTargets';
import { payloadRequiresCall } from '@/utils/studentTargetRef';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';
import type {
  AssignWritingInput,
  WritingAssignSubmission,
} from '@/utils/writingAssign';
import { isSandboxId } from '@/utils/tourSandbox';
import type {
  SetAssignmentTargetsCallInput,
  SetAssignmentTargetsCallResult,
} from '@/hooks/useSetAssignmentTargets';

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
        SetAssignmentTargetsCallInput,
        SetAssignmentTargetsCallResult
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
