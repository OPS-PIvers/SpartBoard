import type { UseFlashcardAssignmentsResult } from '@/hooks/useFlashcardAssignments';
import type {
  AssignmentClassCollections,
  AssignmentLifecycle,
} from '@/hooks/useAssignmentClassActions';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import {
  clearedWindowRule,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

const ASSIGNMENTS = 'flashcard_assignments';

export const FLASHCARD_CLASS_COLLECTIONS = {
  sessionCollection: 'flashcard_sessions',
  assignmentCollection: ASSIGNMENTS,
  refreshIdle: false,
} as const satisfies AssignmentClassCollections;

export interface FlashcardLifecycle extends AssignmentLifecycle {
  end: (assignmentId: string) => Promise<void>;
  reopen: (assignmentId: string) => Promise<void>;
  onWindowCleared: (
    assignmentId: string,
    patch: { openAt?: null; closeAt?: null }
  ) => Promise<void>;
}

export function flashcardLifecycle(
  uid: string,
  actions: Pick<
    UseFlashcardAssignmentsResult,
    'endAssignment' | 'reopenAssignment'
  > &
    Pick<UseSetAssignmentTargetsResult, 'setAssignmentTargets'>
): FlashcardLifecycle {
  return {
    keepLiveForPasses: 'assignment-page',
    end: (id) => actions.endAssignment(id),
    reopen: (id) => actions.reopenAssignment(id),
    onWindowCleared: (id, patch) =>
      syncPointerWindows(
        actions.setAssignmentTargets,
        {
          uid,
          kind: 'flashcards',
          assignmentCollection: ASSIGNMENTS,
          assignmentId: id,
          sessionIdOnRow: true,
        },
        patch,
        clearedWindowRule(patch)
      ),
  };
}
