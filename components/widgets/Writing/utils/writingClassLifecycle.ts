import type { PeriodAccess } from '@/types';
import type {
  AssignmentClassCollections,
  AssignmentLifecycle,
  AssignmentRun,
  AssignmentWriter,
} from '@/hooks/useAssignmentClassActions';
import { closedRow } from '@/hooks/usePeriodAccess';
import type { UseSetAssignmentTargetsResult } from '@/hooks/useSetAssignmentTargets';
import {
  updateWritingSession,
  WRITING_RECORDS_COLLECTION,
} from '@/hooks/useWritingAssignmentSessions';
import {
  clearedWindowRule,
  syncPointerWindows,
} from '@/utils/pointerWindowSync';

/** No client writes a Writing session or its record, so every class action goes through `updateWritingSessionV1`. */
export const WRITING_CLASS_WRITER: AssignmentWriter = {
  commit: async (sessionId, patch) => {
    await updateWritingSession({ sessionId, ...patch });
  },
  mark: async (sessionId, marks) => {
    await updateWritingSession({ sessionId, marks });
  },
  clearWindow: async (sessionId, window) => {
    await updateWritingSession({ sessionId, window });
  },
  closeClass: async (sessionId, key, closedAt, holdForPasses) =>
    (
      await updateWritingSession({
        sessionId,
        periodAccess: { [key]: closedRow(closedAt) },
        endIfAllClosed: true,
        ...(holdForPasses ? { holdForPasses } : {}),
      })
    ).held,
  passes: (sessionId, patch, holdIfAllClosed) =>
    updateWritingSession({
      sessionId,
      ...patch,
      ...(holdIfAllClosed ? { endIfAllClosed: true, holdForPasses: true } : {}),
    }),
  endOrHold: async (sessionId) =>
    (await updateWritingSession({ sessionId, end: true, holdForPasses: true }))
      .held,
  async restore(prev, wasEnded) {
    const rows: Record<string, Partial<PeriodAccess>> = {};
    for (const [k, row] of Object.entries(prev.periodAccess ?? {}))
      rows[k] = {
        state: row.state,
        openAt: row.openAt ?? null,
        closeAt: row.closeAt ?? null,
        ...(row.pausedAt != null ? { pausedAt: row.pausedAt } : {}),
        closedAt: row.closedAt ?? null,
      };
    await updateWritingSession({
      sessionId: prev.id,
      ...(Object.keys(rows).length > 0 ? { periodAccess: rows } : {}),
      ...(wasEnded ? {} : { reopen: true }),
      marks: { closedAt: prev.closedAt ?? null, doneAt: prev.doneAt ?? null },
    });
  },
};

export const WRITING_CLASS_COLLECTIONS = {
  sessionCollection: 'writing_assignment_sessions',
  assignmentCollection: WRITING_RECORDS_COLLECTION,
  refreshIdle: false,
  writer: WRITING_CLASS_WRITER,
} as const satisfies AssignmentClassCollections;

/** Writing's whole-run writes: no run-wide pause, and drafts don't turn in on Close. */
export function writingLifecycle(
  uid: string,
  actions: Pick<UseSetAssignmentTargetsResult, 'setAssignmentTargets'>
): AssignmentLifecycle {
  return {
    end: async (id) => {
      await updateWritingSession({ sessionId: id, end: true });
    },
    // The server's reopen clears the record's closedAt and doneAt marks.
    reopen: async (id) => {
      await updateWritingSession({ sessionId: id, reopen: true });
    },
    keepLiveForPasses: 'assignment-page',
    reopenClearsMarks: true,
    isEnded: (a: Pick<AssignmentRun, 'status'>) => a.status === 'ended',
    onWindowCleared: (id, window) =>
      syncPointerWindows(
        actions.setAssignmentTargets,
        {
          uid,
          kind: 'writing',
          assignmentCollection: WRITING_RECORDS_COLLECTION,
          assignmentId: id,
        },
        window,
        clearedWindowRule(window)
      ),
  };
}
