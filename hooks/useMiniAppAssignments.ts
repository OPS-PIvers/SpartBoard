/**
 * useMiniAppAssignments — per-teacher archive of MiniApp assignments.
 *
 * An "assignment" here is a thin archive row pointing at an underlying
 * MiniAppSession (see `hooks/useMiniAppSession.ts`). The session doc under
 * `/mini_app_sessions/{sessionId}` owns the live student link; this
 * collection gives the library's Archive/In-Progress tabs a stable, sortable
 * per-teacher history that survives session cleanup.
 *
 * Firestore path:
 *   /users/{teacherUid}/miniapp_assignments/{assignmentId}
 *
 * The hook is intentionally minimal: create, end (== mark inactive), delete,
 * and real-time list. Renames are pushed through to the underlying session
 * via `renameAssignment` so both documents stay in sync.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  externalClassIds,
  stageAssignmentClassEdit,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import { viewAsSuppressesBackgroundWrites } from '@/utils/viewAsTab';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { invalidateSessionViewCount } from './useSessionViewCount';
import type {
  AssignmentMode,
  MiniAppAssignment,
  MiniAppItem,
  StudentOverride,
} from '@/types';
import { useSandboxedMiniAppAssignments } from './useTourSandboxed';

const ASSIGNMENTS_COLLECTION = 'miniapp_assignments';
const SESSIONS_COLLECTION = 'mini_app_sessions';

export interface CreateMiniAppAssignmentInput {
  /** M17 E2 F1: caller-supplied id, pre-generated so it can be written onto
   *  the session doc (`MiniAppSession.assignmentId`) before this archive row
   *  exists. Falls back to a fresh UUID when omitted. */
  id?: string;
  sessionId: string;
  app: Pick<MiniAppItem, 'id' | 'title'>;
  assignmentName: string;
  /** Roster IDs the teacher targeted (unified picker output). Mirrored onto
   *  the assignment doc to match the Quiz/VA/GL shape so any future filtering
   *  in the Library shell can key off the assignment list without a
   *  session-doc join. */
  rosterIds?: string[];
  /** Frozen at creation from the org-wide `assignment-modes` admin setting.
   *  Mirrors MiniAppSession.mode. The `submissionsEnabled` field on the
   *  assignment doc is derived from this — callers don't pass it directly. */
  mode?: AssignmentMode;
  /**
   * M17 individual-assignment targeting (spec §5 B3). `targetMode: 'students'`
   * marks the assignment doc; `targetStudents` itself is NOT written here —
   * `setAssignmentTargetsV1` is the sole writer of that field (division of
   * labor, spec §2a). Caller invokes the CF separately after this resolves.
   */
  targetMode?: 'class' | 'students';
  /** M17 B3 — provenance of picked groups (display only). */
  targetGroupIds?: string[];
  /** M17 B3 — per-student accommodation overrides, keyed by `StudentTargetRef` key. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  /** M17 B3 — optional due date (ms epoch), display metadata within the open/close window. */
  dueAt?: number | null;
  /** Mirrors `MiniAppSession.resultsVersion`, so the archive knows it can publish scores. */
  resultsVersion?: 2;
  /** M17 B3 — open/close window (epoch ms). Absent = always open (legacy behavior). */
  openAt?: number | null;
  closeAt?: number | null;
  /** Per-period gate mirrored from the session for the hub. */
  periodGate?: Pick<MiniAppAssignment, 'accessMode' | 'periodAccess'>;
}

export interface UseMiniAppAssignmentsResult {
  /** Retargets an in-progress assignment to new classes on both docs. */
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  assignments: MiniAppAssignment[];
  loading: boolean;
  error: string | null;
  /** Create an archive row for a freshly-created session. Returns the assignmentId. */
  createAssignment: (input: CreateMiniAppAssignmentInput) => Promise<string>;
  /** Rename the assignment and mirror the rename into the underlying session doc. */
  renameAssignment: (assignmentId: string, name: string) => Promise<void>;
  /** Mark the assignment inactive and end the underlying session. */
  endAssignment: (assignmentId: string) => Promise<void>;
  /**
   * Re-open a previously ended share. Symmetric to `endAssignment`: flips the
   * assignment doc's `status` back to `'active'` and the session doc's
   * `status` back to `'active'`. The historical `endedAt` is intentionally
   * left in place — the student gate keys off `status`, not `endedAt`, and
   * preserving the timestamp keeps useful audit history. The session URL
   * works again. Used by the view-only Shared archive's "Reactivate" action.
   */
  reactivateAssignment: (assignmentId: string) => Promise<void>;
  /** Permanently remove the archive row (the session doc is left as-is). */
  deleteAssignment: (assignmentId: string) => Promise<void>;
  /**
   * Durability for the individual-targeting skipped-ref count (canonical
   * B3 rule): persists a plain, PII-free number onto the teacher's own
   * assignment doc so the archive/In-progress row can render a "N skipped"
   * marker after the create-time toast is gone. Names are never persisted.
   */
  setTargetSkippedCount: (assignmentId: string, count: number) => Promise<void>;
}

export const useMiniAppAssignments = (
  userId: string | undefined
): UseMiniAppAssignmentsResult => {
  const [assignments, setAssignments] = useState<MiniAppAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId);
  const [error, setError] = useState<string | null>(null);

  // Adjust state during render when userId transitions — avoids the
  // "set-state-in-effect" anti-pattern while still clearing stale data on
  // sign-out.
  const [prevUserId, setPrevUserId] = useState(userId);
  if (userId !== prevUserId) {
    setPrevUserId(userId);
    if (!userId) {
      setAssignments([]);
      setLoading(false);
      setError(null);
    } else {
      setLoading(true);
    }
  }

  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'users', userId, ASSIGNMENTS_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    const checked = new Set<string>();
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map(
          (d) => ({ ...d.data(), id: d.id }) as MiniAppAssignment
        );
        setAssignments(rows);
        setLoading(false);
        // Rows made before the mirror existed take the session's results version.
        if (viewAsSuppressesBackgroundWrites()) return;
        for (const row of rows) {
          if (row.resultsVersion || !row.sessionId || checked.has(row.id))
            continue;
          checked.add(row.id);
          void (async () => {
            try {
              const session = await getDoc(
                doc(db, SESSIONS_COLLECTION, row.sessionId)
              );
              if (session.data()?.resultsVersion === 2) {
                await updateDoc(
                  doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, row.id),
                  { resultsVersion: 2 }
                );
              }
            } catch (err) {
              console.error('[useMiniAppAssignments] backfill failed:', err);
            }
          })();
        }
      },
      (err) => {
        console.error('[useMiniAppAssignments] Firestore error:', err);
        setError('Failed to load assignments');
        setLoading(false);
      }
    );
    return unsub;
  }, [userId]);

  const createAssignment = useCallback<
    UseMiniAppAssignmentsResult['createAssignment']
  >(
    async (input) => {
      if (!userId) throw new Error('Not authenticated');

      const assignmentId = input.id ?? crypto.randomUUID();
      const now = Date.now();
      const trimmedName = input.assignmentName.trim();

      const cleanedRosterIds = (input.rosterIds ?? []).filter(
        (r): r is string => typeof r === 'string' && r.length > 0
      );

      // Intentionally do NOT mirror `classIds` onto the assignment doc.
      // The student SSO gate reads `classIds[]` from the MiniAppSession (see
      // `mini_app_sessions` Firestore rules); the assignment archive only
      // needs targeting metadata that teacher-side code actually reads back,
      // and no caller reads `assignment.classIds`. Matches the Quiz/VA/GL
      // shape (their assignment docs also store `rosterIds` only).
      const mode: AssignmentMode = input.mode ?? 'submissions';
      const assignment: MiniAppAssignment = {
        id: assignmentId,
        sessionId: input.sessionId,
        appId: input.app.id,
        appTitle: input.app.title,
        assignmentName:
          trimmedName.length > 0
            ? trimmedName
            : `${input.app.title} — ${new Date(now).toLocaleString()}`,
        teacherUid: userId,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        ...(cleanedRosterIds.length > 0 ? { rosterIds: cleanedRosterIds } : {}),
        // Derived from `mode` so the two fields can never diverge.
        submissionsEnabled: mode === 'submissions',
        mode,
        // `targetStudents` is deliberately absent — `setAssignmentTargetsV1`
        // is the sole writer of that field; the caller invokes it separately.
        ...(input.targetMode === 'students'
          ? { targetMode: 'students' as const }
          : {}),
        ...(input.targetGroupIds && input.targetGroupIds.length > 0
          ? { targetGroupIds: input.targetGroupIds }
          : {}),
        ...(input.overridesBySourcedId &&
        Object.keys(input.overridesBySourcedId).length > 0
          ? { overridesBySourcedId: input.overridesBySourcedId }
          : {}),
        ...(input.dueAt != null ? { dueAt: input.dueAt } : {}),
        ...(input.resultsVersion
          ? { resultsVersion: input.resultsVersion }
          : {}),
        ...(input.openAt != null ? { openAt: input.openAt } : {}),
        ...(input.closeAt != null ? { closeAt: input.closeAt } : {}),
        ...(input.periodGate?.periodAccess
          ? {
              accessMode: input.periodGate.accessMode,
              periodAccess: input.periodGate.periodAccess,
            }
          : {}),
      };

      await setDoc(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        assignment
      );
      return assignmentId;
    },
    [userId]
  );

  const renameAssignment = useCallback<
    UseMiniAppAssignmentsResult['renameAssignment']
  >(
    async (assignmentId, name) => {
      if (!userId) throw new Error('Not authenticated');
      const trimmed = name.trim();
      const now = Date.now();

      // Look up the sessionId so we can mirror the rename.
      const assignment = assignments.find((a) => a.id === assignmentId);

      await updateDoc(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        { assignmentName: trimmed, updatedAt: now }
      );

      if (assignment?.sessionId) {
        try {
          await updateDoc(doc(db, SESSIONS_COLLECTION, assignment.sessionId), {
            assignmentName: trimmed,
          });
        } catch (err) {
          // Session may have been deleted; don't block the rename.
          console.warn(
            '[useMiniAppAssignments] session rename mirror failed',
            err
          );
        }
      }
    },
    [userId, assignments]
  );

  // The local list can be stale (row just created, listener still loading), so
  // fall back to reading the row before deciding which session to touch.
  const loadAssignmentRow = useCallback(
    async (
      assignmentId: string
    ): Promise<Pick<MiniAppAssignment, 'sessionId' | 'status'> | null> => {
      if (!userId) return null;
      const local = assignments.find((a) => a.id === assignmentId);
      if (local) return local;
      const snap = await getDoc(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId)
      );
      return snap.exists() ? (snap.data() as MiniAppAssignment) : null;
    },
    [userId, assignments]
  );

  const endAssignment = useCallback<
    UseMiniAppAssignmentsResult['endAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const row = await loadAssignmentRow(assignmentId);

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        { status: 'inactive', updatedAt: now }
      );
      if (row?.sessionId) {
        batch.update(doc(db, SESSIONS_COLLECTION, row.sessionId), {
          status: 'ended',
          endedAt: now,
        });
      }
      await batch.commit();
    },
    [userId, loadAssignmentRow]
  );

  const reactivateAssignment = useCallback<
    UseMiniAppAssignmentsResult['reactivateAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const assignment = await loadAssignmentRow(assignmentId);

      // Row and session flip together so a failed session write can't leave a row that says active over a dead link.
      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        { status: 'active', updatedAt: now }
      );
      if (assignment?.sessionId) {
        // The student gate keys off `status`; the old `endedAt` stays as audit history.
        batch.update(doc(db, SESSIONS_COLLECTION, assignment.sessionId), {
          status: 'active',
        });
      }
      await batch.commit();

      if (assignment?.sessionId) {
        // Drop any cached view count so the Shared row re-issues the
        // aggregation query on next mount — students opening the link
        // post-reactivate will be missed otherwise (the cache is keyed
        // by sessionId and module-scoped, so it survives unmount).
        invalidateSessionViewCount('mini_app_sessions', assignment.sessionId);
      }
    },
    [userId, loadAssignmentRow]
  );

  const deleteAssignment = useCallback<
    UseMiniAppAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const row = await loadAssignmentRow(assignmentId);

      // Deleting a live row also ends its session so students stop submitting.
      const batch = writeBatch(db);
      batch.delete(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId)
      );
      if (row?.sessionId && row.status === 'active') {
        batch.update(doc(db, SESSIONS_COLLECTION, row.sessionId), {
          status: 'ended',
          endedAt: Date.now(),
        });
      }
      await batch.commit();
    },
    [userId, loadAssignmentRow]
  );

  const setTargetSkippedCount = useCallback<
    UseMiniAppAssignmentsResult['setTargetSkippedCount']
  >(
    async (assignmentId, count) => {
      if (!userId) throw new Error('Not authenticated');
      await updateDoc(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        { targetSkippedCount: count, updatedAt: Date.now() }
      );
    },
    [userId]
  );

  const setAssignmentClasses = useCallback<
    UseMiniAppAssignmentsResult['setAssignmentClasses']
  >(
    async (assignmentId, classEdit) => {
      if (!userId) throw new Error('Not authenticated');
      const assignment = assignments.find((a) => a.id === assignmentId);
      if (!assignment) throw new Error('Assignment not found');
      const sessionRef = doc(db, SESSIONS_COLLECTION, assignment.sessionId);
      const session = await getDoc(sessionRef);
      const commitEdit = () => {
        const batch = writeBatch(db);
        stageAssignmentClassEdit(batch, {
          assignmentRef: doc(
            db,
            'users',
            userId,
            ASSIGNMENTS_COLLECTION,
            assignmentId
          ),
          sessionRef,
          keepClassIds: externalClassIds(session.data()?.classIds as unknown[]),
          currentSession: session.data(),
          edit: classEdit,
          now: Date.now(),
          sessionFields: [],
        });
        return batch.commit();
      };
      await withVerifiedClassesRetry(
        userId,
        classEdit.classIds.length > 0,
        commitEdit
      );
    },
    [userId, assignments]
  );

  return useSandboxedMiniAppAssignments({
    assignments,
    loading,
    error,
    createAssignment,
    renameAssignment,
    endAssignment,
    reactivateAssignment,
    deleteAssignment,
    setTargetSkippedCount,
    setAssignmentClasses,
  });
};
