// The one Flashcards assign write: assignment, per-student targets and tagged standards.
import { doc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type { StudentOverride, StudentTargetRef } from '@/types';
import type { CreateFlashcardAssignmentInput } from '@/hooks/useFlashcardAssignments';
import {
  buildSetAssignmentTargetsPayload,
  payloadRequiresCall,
} from '@/utils/studentTargetRef';
import { buildMixedTargetsPayload } from '@/utils/assignTargets';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { saveAssignedStandards } from '@/hooks/gradebook/useGradebookColumnWrites';
import type { FlashcardAssignSubmission } from './flashcardAssign';
import { isSandboxId } from '@/utils/tourSandbox';

/** Mirrors `functions/src/studentAssignmentTargets.ts`'s input and result. */
export interface SetAssignmentTargetsCallableInput {
  assignmentId: string;
  kind: 'flashcards';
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
export interface SetAssignmentTargetsCallableResult {
  written: number;
  removed: number;
  skipped: { ref: StudentTargetRef; reason: string }[];
  skippedExclusions?: { ref: StudentTargetRef; reason: string }[];
}

export interface FlashcardAssignSubmitDeps {
  uid: string | undefined;
  createAssignment: (input: CreateFlashcardAssignmentInput) => Promise<string>;
  /** The Analysis flag: tagged standards ride the assignment for its rollups. */
  saveStandards: boolean;
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
}

/** Writes the assignment and its targets; returns the session id. */
export async function submitFlashcardAssignment(
  deps: FlashcardAssignSubmitDeps,
  { input, expandedTargeting, studentTargetClassIds }: FlashcardAssignSubmission
): Promise<string> {
  const { addToast } = deps;
  const sessionId = await deps.createAssignment(input);
  const payload = studentTargetClassIds
    ? buildMixedTargetsPayload(undefined, {
        targeting: expandedTargeting,
        studentTargetClassIds,
      })
    : buildSetAssignmentTargetsPayload(undefined, expandedTargeting);
  if (payloadRequiresCall(payload) && !isSandboxId(sessionId)) {
    try {
      const callable = httpsCallable<
        SetAssignmentTargetsCallableInput,
        SetAssignmentTargetsCallableResult
      >(functions, 'setAssignmentTargetsV1');
      const res = await callable({
        assignmentId: sessionId,
        kind: 'flashcards',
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
        if (deps.uid) {
          await setDoc(
            doc(db, 'users', deps.uid, 'flashcard_assignments', sessionId),
            { targetSkippedCount: skippedCount },
            { merge: true }
          );
        }
      }
    } catch (err) {
      console.warn('[Flashcards] Failed to apply individual targeting:', err);
      addToast(
        'Could not apply individual targeting. Try editing the assignment again.',
        'error'
      );
    }
  }
  if (deps.saveStandards && !isSandboxId(sessionId))
    saveAssignedStandards(
      deps.uid,
      'flashcards',
      sessionId,
      input.set.targets,
      (message) => addToast(message, 'error')
    );
  return sessionId;
}
