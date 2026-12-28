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
import { withIssuedClassIds } from '@/utils/sessionClassIds';
import {
  externalClassIds,
  issuedClassEdit,
  stageAssignmentClassEdit,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import { viewAsSuppressesBackgroundWrites } from '@/utils/viewAsTab';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { audienceSessionFields } from '@/utils/staffAudience';
import { invalidateSessionViewCount } from './useSessionViewCount';
import type {
  AssignmentAudience,
  AssignmentMode,
  MiniAppAssignment,
  MiniAppItem,
  MiniAppSession,
  AssignmentWindowFields,
  AssignmentTargetingFields,
} from '@/types';
import { useSandboxedMiniAppAssignments } from './useTourSandboxed';

const ASSIGNMENTS_COLLECTION = 'miniapp_assignments';
const SESSIONS_COLLECTION = 'mini_app_sessions';

export interface CreateMiniAppAssignmentInput
  extends
    AssignmentWindowFields,
    Pick<
      AssignmentTargetingFields,
      'targetMode' | 'targetGroupIds' | 'overridesBySourcedId'
    > {
  id?: string;
  sessionId: string;
  app: Pick<MiniAppItem, 'id' | 'title'>;
  assignmentName: string;
  rosterIds?: string[];
  mode?: AssignmentMode;
  audience?: AssignmentAudience;
  resultsVersion?: 2;
  periodGate?: Pick<MiniAppAssignment, 'accessMode' | 'periodAccess'>;
}

export interface UseMiniAppAssignmentsResult {
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  assignments: MiniAppAssignment[];
  loading: boolean;
  error: string | null;
  createAssignment: (input: CreateMiniAppAssignmentInput) => Promise<string>;
  renameAssignment: (assignmentId: string, name: string) => Promise<void>;
  endAssignment: (assignmentId: string) => Promise<void>;
  reactivateAssignment: (assignmentId: string) => Promise<void>;
  deleteAssignment: (assignmentId: string) => Promise<void>;
  setTargetSkippedCount: (assignmentId: string, count: number) => Promise<void>;
}

export const useMiniAppAssignments = (
  userId: string | undefined
): UseMiniAppAssignmentsResult => {
  const [assignments, setAssignments] = useState<MiniAppAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId);
  const [error, setError] = useState<string | null>(null);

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
              const data = session.data() as
                Partial<MiniAppSession> | undefined;
              const missing = {
                ...(data?.resultsVersion === 2
                  ? { resultsVersion: 2 as const }
                  : {}),
                ...(row.audience ? {} : audienceSessionFields(data?.audience)),
              };
              if (Object.keys(missing).length > 0) {
                await updateDoc(
                  doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, row.id),
                  missing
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
        submissionsEnabled: mode === 'submissions',
        mode,
        ...audienceSessionFields(input.audience),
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
        await withIssuedClassIds(assignment)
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
          console.warn(
            '[useMiniAppAssignments] session rename mirror failed',
            err
          );
        }
      }
    },
    [userId, assignments]
  );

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

      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, ASSIGNMENTS_COLLECTION, assignmentId),
        { status: 'active', updatedAt: now }
      );
      if (assignment?.sessionId) {
        batch.update(doc(db, SESSIONS_COLLECTION, assignment.sessionId), {
          status: 'active',
        });
      }
      await batch.commit();

      if (assignment?.sessionId) {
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
      const issuedEdit = await issuedClassEdit(classEdit, session.data());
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
          edit: issuedEdit,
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
