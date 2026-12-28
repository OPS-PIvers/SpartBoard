import { useCallback, useMemo } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import {
  externalClassIds,
  issuedClassEdit,
  stageAssignmentClassEdit,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import { invalidateSessionViewCount } from './useSessionViewCount';
import {
  type SharedSource,
  useSharedSubscription,
} from './useSharedSubscription';
import { dedupeStepsById } from './useGuidedLearningSession';
import {
  formatCanonicalAnswer,
  gradeGuidedLearningResponseForPublish,
} from '@/utils/studentResultsPublish';
import {
  glGradeDoc,
  glGradeRef,
  type GlGradeDoc,
} from '@/utils/guidedLearningGradeDocs';

export { formatCanonicalAnswer };
import {
  GL_CONTENT_COLLECTION,
  GL_CONTENT_DOC,
} from '@/utils/guidedLearningSessionContent';
import type {
  AudienceSessionFields,
  AssignmentMode,
  GuidedLearningAssignment,
  GuidedLearningAssignmentStatus,
  GuidedLearningResponse,
  GuidedLearningScoreVisibility,
  GuidedLearningSet,
  GuidedLearningStep,
  ResultsProtection,
  StudentOverride,
  GuidedLearningSession,
} from '@/types';
import { useSandboxedGuidedLearningAssignments } from './useTourSandboxed';
import { audienceSessionFields } from '@/utils/staffAudience';
import { endSessionPatch } from '@/utils/sessionLifecycle';

const GL_ASSIGNMENTS_COLLECTION = 'guided_learning_assignments';
const GL_SESSIONS_COLLECTION = 'guided_learning_sessions';
const GL_SESSION_RESPONSES_SUBCOLLECTION = 'responses';

export interface CreateAssignmentInput extends AudienceSessionFields {
  sessionId: string;
  setId: string;
  setTitle: string;
  source?: 'personal' | 'building';
  rosterIds?: string[];
  assignmentMode?: AssignmentMode;
  targetGroupIds?: string[];
  overridesBySourcedId?: Record<string, StudentOverride>;
  openAt?: number;
  closeAt?: number;
  dueAt?: number;
  periodGate?: Pick<GuidedLearningSession, 'accessMode' | 'periodAccess'>;
  answerKeys?: GuidedLearningAssignment['answerKeys'];
  stepTargets?: GuidedLearningAssignment['stepTargets'];
}

export interface UseGuidedLearningAssignmentsResult {
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  assignments: GuidedLearningAssignment[];
  loading: boolean;
  error: string | null;
  hasOlder: boolean;
  showOlder: () => void;
  createAssignment: (
    input: CreateAssignmentInput
  ) => Promise<GuidedLearningAssignment>;
  archiveAssignment: (assignmentId: string) => Promise<void>;
  unarchiveAssignment: (assignmentId: string) => Promise<void>;
  deleteAssignment: (assignmentId: string) => Promise<void>;
  publishAssignmentScores: (
    assignmentId: string,
    glData: GuidedLearningSet,
    visibility: Exclude<GuidedLearningScoreVisibility, 'none'>,
    protection?: ResultsProtection
  ) => Promise<{ responsesUpdated: number }>;
  unpublishAssignmentScores: (assignmentId: string) => Promise<void>;
}

export const GL_ASSIGNMENTS_PAGE_SIZE = 50;
const GL_MARKED_LIMIT = 200;

interface AssignmentsState {
  open: GuidedLearningAssignment[];
  recent: GuidedLearningAssignment[];
  recentLimit: number;
  openLoaded: boolean;
  recentLoaded: boolean;
  error: string | null;
}

const olderLoaders = new Map<string, () => void>();

const toAssignments = (snap: QuerySnapshot): GuidedLearningAssignment[] =>
  snap.docs.map((d) => ({ ...d.data(), id: d.id }) as GuidedLearningAssignment);

const assignmentsSource: SharedSource<AssignmentsState> = {
  id: 'gl-assignments',
  initial: {
    open: [],
    recent: [],
    recentLimit: GL_ASSIGNMENTS_PAGE_SIZE,
    openLoaded: false,
    recentLoaded: false,
    error: null,
  },
  start: (userId, update) => {
    const ref = collection(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION);
    const onError = (err: unknown) => {
      console.error('[useGuidedLearningAssignments] Firestore error:', err);
      update((prev) => ({
        ...prev,
        openLoaded: true,
        recentLoaded: true,
        error: 'Failed to load guided learning assignments',
      }));
    };
    const openUnsub = onSnapshot(
      query(ref, where('status', '==', 'active')),
      (snap) =>
        update((prev) => ({
          ...prev,
          open: toAssignments(snap),
          openLoaded: true,
        })),
      onError
    );
    let recentLimit = GL_ASSIGNMENTS_PAGE_SIZE;
    let recentUnsub = (): void => undefined;
    const listenRecent = () => {
      const pageLimit = recentLimit;
      recentUnsub();
      recentUnsub = onSnapshot(
        query(ref, orderBy('createdAt', 'desc'), limit(pageLimit)),
        (snap) =>
          update((prev) => ({
            ...prev,
            recent: toAssignments(snap),
            recentLimit: pageLimit,
            recentLoaded: true,
          })),
        onError
      );
    };
    listenRecent();
    olderLoaders.set(userId, () => {
      recentLimit += GL_ASSIGNMENTS_PAGE_SIZE;
      listenRecent();
    });
    return () => {
      olderLoaders.delete(userId);
      openUnsub();
      recentUnsub();
    };
  },
};

const markedSource: SharedSource<GuidedLearningAssignment[]> = {
  id: 'gl-assignments-marked',
  initial: [],
  start: (userId, update) =>
    onSnapshot(
      query(
        collection(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION),
        where('closedAt', '>', 0),
        orderBy('closedAt', 'desc'),
        limit(GL_MARKED_LIMIT)
      ),
      (snap) => update(() => toAssignments(snap)),
      (err) =>
        console.error('[useGuidedLearningAssignments] Closed rows error:', err)
    ),
};

export const mergeAssignments = (
  open: GuidedLearningAssignment[],
  recent: GuidedLearningAssignment[]
): GuidedLearningAssignment[] => {
  const byId = new Map<string, GuidedLearningAssignment>();
  for (const a of [...recent, ...open]) {
    const prev = byId.get(a.id);
    if (!prev || a.updatedAt >= prev.updatedAt) byId.set(a.id, a);
  }
  return [...byId.values()].sort((x, y) => y.createdAt - x.createdAt);
};

export const useGuidedLearningAssignments = (
  userId: string | undefined,
  assignedTabOn = false
): UseGuidedLearningAssignmentsResult => {
  const shared = useSharedSubscription(assignmentsSource, userId ?? null);
  const marked = useSharedSubscription(
    markedSource,
    assignedTabOn && userId ? userId : null
  );
  const assignments = useMemo(
    () => mergeAssignments(shared.open, [...shared.recent, ...marked]),
    [shared.open, shared.recent, marked]
  );
  const loading = userId ? !(shared.openLoaded && shared.recentLoaded) : false;
  const error = userId ? shared.error : null;
  const hasOlder = !!userId && shared.recent.length >= shared.recentLimit;
  const showOlder = useCallback(() => {
    if (userId) olderLoaders.get(userId)?.();
  }, [userId]);

  const createAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['createAssignment']
  >(
    async (input) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const rosterIds = (input.rosterIds ?? []).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
      );
      const assignment: GuidedLearningAssignment = {
        id: input.sessionId,
        sessionId: input.sessionId,
        setId: input.setId,
        setTitle: input.setTitle,
        teacherUid: userId,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        source: input.source,
        ...(rosterIds.length > 0 ? { rosterIds } : {}),
        assignmentMode: input.assignmentMode ?? 'submissions',
        ...(input.targetGroupIds && input.targetGroupIds.length > 0
          ? { targetGroupIds: input.targetGroupIds }
          : {}),
        ...(input.overridesBySourcedId &&
        Object.keys(input.overridesBySourcedId).length > 0
          ? { overridesBySourcedId: input.overridesBySourcedId }
          : {}),
        ...(input.openAt !== undefined ? { openAt: input.openAt } : {}),
        ...(input.closeAt !== undefined ? { closeAt: input.closeAt } : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
        ...(input.answerKeys && Object.keys(input.answerKeys).length > 0
          ? { answerKeys: input.answerKeys }
          : {}),
        ...(input.stepTargets && Object.keys(input.stepTargets).length > 0
          ? { stepTargets: input.stepTargets }
          : {}),
        ...(input.periodGate?.periodAccess
          ? {
              accessMode: input.periodGate.accessMode,
              periodAccess: input.periodGate.periodAccess,
            }
          : {}),
        ...audienceSessionFields(input.audience),
      };
      await setDoc(
        doc(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION, input.sessionId),
        await withIssuedClassIds(assignment)
      );
      return assignment;
    },
    [userId]
  );

  const setStatus = useCallback(
    async (
      assignmentId: string,
      status: GuidedLearningAssignmentStatus
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      await updateDoc(
        doc(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION, assignmentId),
        {
          status,
          updatedAt: now,
          archivedAt: status === 'archived' ? now : null,
        }
      );
    },
    [userId]
  );

  const archiveAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['archiveAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const rowPatch: Record<string, unknown> = {
        status: 'archived',
        updatedAt: now,
        archivedAt: now,
      };
      const sessionRef = doc(db, GL_SESSIONS_COLLECTION, assignmentId);
      const sessionSnap = await getDoc(sessionRef);
      const closeAt: unknown = sessionSnap.data()?.closeAt;
      const closeSession =
        sessionSnap.exists() &&
        !(typeof closeAt === 'number' && closeAt <= now);
      if (closeSession) rowPatch.closeAt = now;
      const batch = writeBatch(db);
      batch.update(
        doc(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION, assignmentId),
        rowPatch
      );
      if (closeSession)
        batch.update(sessionRef, endSessionPatch('guidedLearning', now));
      await batch.commit();
    },
    [userId]
  );

  const unarchiveAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['unarchiveAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, 'active');
      invalidateSessionViewCount('guided_learning_sessions', assignmentId);
    },
    [setStatus]
  );

  const deleteAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');

      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          GL_SESSIONS_COLLECTION,
          assignmentId,
          GL_SESSION_RESPONSES_SUBCOLLECTION
        )
      );
      const BATCH_LIMIT = 250;
      for (let i = 0; i < responseDocs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        responseDocs.slice(i, i + BATCH_LIMIT).forEach((d) => {
          batch.delete(d.ref);
          batch.delete(glGradeRef(assignmentId, d.id));
        });
        await batch.commit();
      }

      const sessionSnap = await getDoc(
        doc(db, GL_SESSIONS_COLLECTION, assignmentId)
      );
      if (sessionSnap.data()?.stepsInContent === true) {
        await deleteDoc(
          doc(
            db,
            GL_SESSIONS_COLLECTION,
            assignmentId,
            GL_CONTENT_COLLECTION,
            GL_CONTENT_DOC
          )
        );
      }

      const finalBatch = writeBatch(db);
      finalBatch.delete(doc(db, GL_SESSIONS_COLLECTION, assignmentId));
      finalBatch.delete(
        doc(db, 'users', userId, GL_ASSIGNMENTS_COLLECTION, assignmentId)
      );
      await finalBatch.commit();
    },
    [userId]
  );

  const unpublishAssignmentScores = useCallback<
    UseGuidedLearningAssignmentsResult['unpublishAssignmentScores']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        GL_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(db, GL_SESSIONS_COLLECTION, assignmentId);
      const batch = writeBatch(db);
      batch.update(assignmentRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        revealedAnswers: deleteField(),
        updatedAt: now,
      });
      batch.update(sessionRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        revealedAnswers: deleteField(),
        protection: deleteField(),
      });
      await batch.commit();
      const keyed = (
        await readAllDocsPaged(
          collection(
            db,
            GL_SESSIONS_COLLECTION,
            assignmentId,
            GL_SESSION_RESPONSES_SUBCOLLECTION
          )
        )
      ).filter((d) => d.data().revealedAnswers != null);
      for (let i = 0; i < keyed.length; i += 400) {
        const chunk = writeBatch(db);
        for (const d of keyed.slice(i, i + 400))
          chunk.update(d.ref, { revealedAnswers: deleteField() });
        await chunk.commit();
      }
    },
    [userId]
  );

  const publishAssignmentScores = useCallback<
    UseGuidedLearningAssignmentsResult['publishAssignmentScores']
  >(
    async (assignmentId, glData, visibility, protection) => {
      if (!userId) throw new Error('Not authenticated');
      if ((visibility as string) === 'none') {
        throw new Error(
          'publishAssignmentScores: visibility "none" is not allowed — use unpublishAssignmentScores instead.'
        );
      }

      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        GL_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(db, GL_SESSIONS_COLLECTION, assignmentId);

      const dedupedSteps = dedupeStepsById(glData.steps);
      const stepsById = new Map<string, GuidedLearningStep>();
      for (const s of dedupedSteps) {
        stepsById.set(s.id, s);
      }
      const gradableStepIds = new Set<string>();
      for (const s of dedupedSteps) {
        if (s.question) gradableStepIds.add(s.id);
      }

      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          GL_SESSIONS_COLLECTION,
          assignmentId,
          GL_SESSION_RESPONSES_SUBCOLLECTION
        )
      );

      const revealedAnswers: Record<string, string> | null =
        visibility === 'score-responses-and-answers' ? {} : null;
      if (revealedAnswers) {
        for (const s of dedupedSteps) {
          const formatted = formatCanonicalAnswer(s);
          if (formatted !== null) revealedAnswers[s.id] = formatted;
        }
      }

      interface ResponseUpdate {
        ref: ReturnType<typeof doc>;
        patch: {
          score: number;
          answers: GuidedLearningResponse['answers'];
          revealedAnswers:
            Record<string, string> | ReturnType<typeof deleteField>;
        };
        gradeRef: ReturnType<typeof doc>;
        grade: GlGradeDoc;
      }
      const updates: ResponseUpdate[] = [];
      const lateRevealIds: string[] = [];
      for (const d of responseDocs) {
        const data = d.data() as GuidedLearningResponse;
        if (typeof data.completedAt !== 'number') {
          if (Array.isArray(data.answers) && data.answers.length > 0)
            lateRevealIds.push(d.ref.id);
          continue;
        }
        const { score, answers: gradedAnswers } =
          gradeGuidedLearningResponseForPublish(
            data,
            stepsById,
            gradableStepIds.size
          );
        updates.push({
          ref: d.ref,
          patch: {
            score,
            answers: gradedAnswers,
            revealedAnswers: revealedAnswers ?? deleteField(),
          },
          gradeRef: glGradeRef(assignmentId, d.id),
          grade: glGradeDoc(data, score, now),
        });
      }

      const MAX_BATCH_WRITES = 400;
      const RESPONSES_PER_BATCH = MAX_BATCH_WRITES / 2;
      const firstBatch = writeBatch(db);
      firstBatch.update(assignmentRef, {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        revealedAnswers: revealedAnswers ?? deleteField(),
        lateRevealIds: revealedAnswers ? lateRevealIds : deleteField(),
        updatedAt: now,
      });
      const sessionPatch: Record<string, unknown> = {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        protection: protection ?? deleteField(),
      };
      sessionPatch.revealedAnswers = deleteField();
      firstBatch.update(sessionRef, sessionPatch);

      const firstChunkSize = Math.min(updates.length, RESPONSES_PER_BATCH - 1);
      for (let i = 0; i < firstChunkSize; i++) {
        firstBatch.update(updates[i].ref, updates[i].patch);
        firstBatch.set(updates[i].gradeRef, updates[i].grade);
      }
      await firstBatch.commit();
      let responsesCommitted = firstChunkSize;

      try {
        for (
          let cursor = firstChunkSize;
          cursor < updates.length;
          cursor += RESPONSES_PER_BATCH
        ) {
          const chunk = updates.slice(cursor, cursor + RESPONSES_PER_BATCH);
          const chunkBatch = writeBatch(db);
          for (const u of chunk) {
            chunkBatch.update(u.ref, u.patch);
            chunkBatch.set(u.gradeRef, u.grade);
          }
          await chunkBatch.commit();
          responsesCommitted += chunk.length;
        }
      } catch (err) {
        const cause = err instanceof Error ? err.message : String(err);
        throw new Error(
          `Partial publish: ${responsesCommitted} of ${updates.length} student responses graded. Re-run "Publish scores" to finish. (${cause})`,
          { cause: err }
        );
      }

      return { responsesUpdated: updates.length };
    },
    [userId]
  );

  const setAssignmentClasses = useCallback<
    UseGuidedLearningAssignmentsResult['setAssignmentClasses']
  >(
    async (assignmentId, classEdit) => {
      if (!userId) throw new Error('Not authenticated');
      const sessionRef = doc(db, GL_SESSIONS_COLLECTION, assignmentId);
      const session = await getDoc(sessionRef);
      const issuedEdit = await issuedClassEdit(classEdit, session.data());
      const commitEdit = () => {
        const batch = writeBatch(db);
        stageAssignmentClassEdit(batch, {
          assignmentRef: doc(
            db,
            'users',
            userId,
            GL_ASSIGNMENTS_COLLECTION,
            assignmentId
          ),
          sessionRef,
          keepClassIds: externalClassIds(session.data()?.classIds as unknown[]),
          currentSession: session.data(),
          edit: issuedEdit,
          now: Date.now(),
          sessionFields: ['classId', 'periodNames'],
        });
        return batch.commit();
      };
      await withVerifiedClassesRetry(
        userId,
        classEdit.classIds.length > 0,
        commitEdit
      );
    },
    [userId]
  );

  return useSandboxedGuidedLearningAssignments(
    {
      assignments,
      loading,
      error,
      hasOlder,
      showOlder,
      createAssignment,
      archiveAssignment,
      unarchiveAssignment,
      deleteAssignment,
      publishAssignmentScores,
      unpublishAssignmentScores,
      setAssignmentClasses,
    },
    userId
  );
};
