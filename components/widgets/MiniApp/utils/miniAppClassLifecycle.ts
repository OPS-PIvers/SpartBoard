import type { UseMiniAppAssignmentsResult } from '@/hooks/useMiniAppAssignments';
import type {
  AssignmentClassCollections,
  AssignmentLifecycle,
  AssignmentRun,
} from '@/hooks/useAssignmentClassActions';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import {
  clearedWindowRule,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

const ASSIGNMENTS = 'miniapp_assignments';

export const MINI_APP_CLASS_COLLECTIONS = {
  sessionCollection: 'mini_app_sessions',
  assignmentCollection: ASSIGNMENTS,
  refreshIdle: false,
} as const satisfies AssignmentClassCollections;

export interface MiniAppLifecycle extends AssignmentLifecycle {
  end: (assignmentId: string) => Promise<void>;
  reopen: (assignmentId: string) => Promise<void>;
  isEnded: (a: Pick<AssignmentRun, 'status'>) => boolean;
  onWindowCleared: (
    assignmentId: string,
    patch: { openAt?: null; closeAt?: null }
  ) => Promise<void>;
}

export function miniAppLifecycle(
  uid: string,
  actions: Pick<
    UseMiniAppAssignmentsResult,
    'endAssignment' | 'reactivateAssignment'
  > &
    Pick<UseSetAssignmentTargetsResult, 'setAssignmentTargets'>
): MiniAppLifecycle {
  return {
    keepLiveForPasses: 'assignment-page',
    end: (id) => actions.endAssignment(id),
    reopen: (id) => actions.reactivateAssignment(id),
    isEnded: (a) => a.status === 'inactive',
    onWindowCleared: (id, patch) =>
      syncPointerWindows(
        actions.setAssignmentTargets,
        {
          uid,
          kind: 'mini-app',
          assignmentCollection: ASSIGNMENTS,
          assignmentId: id,
          sessionIdOnRow: true,
        },
        patch,
        clearedWindowRule(patch)
      ),
  };
}
