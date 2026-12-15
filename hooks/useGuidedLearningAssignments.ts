/**
 * useGuidedLearningAssignments hook
 *
 * Per-teacher archive of guided learning assignments. An assignment is the
 * durable record of a GuidedLearningSession the teacher handed out to
 * students — it lives under /users/{teacherUid}/guided_learning_assignments/
 * and is paired 1:1 with a /guided_learning_sessions/{sessionId} doc.
 *
 * Guided Learning doesn't have the same join-code / lifecycle surface as
 * Quiz, so this hook is intentionally small: record new assignments when the
 * teacher "assigns" a set, archive them to remove from the In Progress tab,
 * and delete them (plus the session + responses) permanently.
 */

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
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import {
  externalClassIds,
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
  /** The session id (also becomes the assignment id). */
  sessionId: string;
  /** The set that was assigned. */
  setId: string;
  setTitle: string;
  /** Whether the set came from the personal (Drive) or building library. */
  source?: 'personal' | 'building';
  /** Unified roster targeting (rosters are the single source of truth for
   *  assignments; ClassLink-imported rosters carry `classlinkClassId` so the
   *  student SSO gate resolves via session derivation). */
  rosterIds?: string[];
  /** Frozen at creation from the org-wide `assignment-modes` admin setting.
   *  Stored under `assignmentMode` (not `mode`) to avoid colliding with the
   *  GL session's existing play-mode field. Defaults to `'submissions'`. */
  assignmentMode?: AssignmentMode;
  /** Individual-student targeting (spec §5 B3): `targetMode` and
   *  `targetStudents` are persisted server-side only, by
   *  `setAssignmentTargetsV1` — the client never writes them. */
  targetGroupIds?: string[];
  /** Keyed by `studentTargetRefKey` — see `utils/studentTargetRef.ts`. */
  overridesBySourcedId?: Record<string, StudentOverride>;
  openAt?: number;
  closeAt?: number;
  dueAt?: number;
  /** Per-period gate mirrored from the session for the hub. */
  periodGate?: Pick<GuidedLearningSession, 'accessMode' | 'periodAccess'>;
  answerKeys?: GuidedLearningAssignment['answerKeys'];
  stepTargets?: GuidedLearningAssignment['stepTargets'];
}

export interface UseGuidedLearningAssignmentsResult {
  /** Retargets an in-progress assignment to new classes on both docs. */
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  assignments: GuidedLearningAssignment[];
  loading: boolean;
  error: string | null;
  /** True when closed assignments older than the loaded pages may exist. */
  hasOlder: boolean;
  /** Loads the next page of closed assignments. */
  showOlder: () => void;
  /** Persist a new assignment entry (usually right after createSession). */
  createAssignment: (
    input: CreateAssignmentInput
  ) => Promise<GuidedLearningAssignment>;
  /** Move an assignment to the Archive tab (session stays queryable). */
  archiveAssignment: (assignmentId: string) => Promise<void>;
  /** Move an archived assignment back into In Progress. */
  unarchiveAssignment: (assignmentId: string) => Promise<void>;
  /** Delete assignment + session + all responses permanently. */
  deleteAssignment: (assignmentId: string) => Promise<void>;
  /**
   * Publish student-facing score visibility for an archived assignment.
   * Mirrors `useQuizAssignments.publishAssignmentScores`: recomputes
   * per-response `isCorrect` + `score`, mirrors the visibility flag onto
   * the session doc, and writes `revealedAnswers` onto each submitted
   * response iff the teacher chose `'score-responses-and-answers'`
   * (never the session doc). Pre-existing
   * per-response values are overwritten so the operation is idempotent
   * and self-correcting (responses submitted in student-mode are
   * written with `isCorrect: null`).
   *
   * The signature deliberately excludes `'none'` — use
   * {@link UseGuidedLearningAssignmentsResult.unpublishAssignmentScores}
   * for the rollback path, which is a cheap two-write batch that
   * doesn't require fabricating a placeholder `GuidedLearningSet`.
   */
  publishAssignmentScores: (
    assignmentId: string,
    glData: GuidedLearningSet,
    visibility: Exclude<GuidedLearningScoreVisibility, 'none'>,
    protection?: ResultsProtection
  ) => Promise<{ responsesUpdated: number }>;
  /**
   * Revoke published score visibility for an assignment. Clears
   * `scoreVisibility` + `scorePublishedAt` on the assignment doc (via
   * `deleteField()`) and wipes `revealedAnswers` on the mirrored
   * session doc and on every response. Per-response `score` / `isCorrect` are left intact —
   * student-side rendering gates on `session.scoreVisibility`.
   */
  unpublishAssignmentScores: (assignmentId: string) => Promise<void>;
}

/** Closed assignments listed before "Show older"; open ones are always listed in full. */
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

// Per teacher: raises the recent listener's limit by one page.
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
    // Equality-only, so no composite index; open assignments are never capped.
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

// Rows closed through the Assigned tab, which may still wait on publishing past the recent page.
const markedSource: SharedSource<GuidedLearningAssignment[]> = {
  id: 'gl-assignments-marked',
  initial: [],
  start: (userId, update) =>
    // Single-field range, so no composite index.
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

/** Open and recent listeners overlap; keep the fresher copy of each doc, newest first. */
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
        assignment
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
      // Archive also closes the session, the same closeAt write as Close now; an earlier close stands.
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

  // Unarchive leaves the session closed; the teacher reopens it with Edit window in the Assignments hub.
  const unarchiveAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['unarchiveAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, 'active');
      // Drop any cached view count so the Shared row re-issues the
      // aggregation query on next mount; the cache is module-scoped and
      // would otherwise hold the pre-archive count forever.
      invalidateSessionViewCount('guided_learning_sessions', assignmentId);
    },
    [setStatus]
  );

  const deleteAssignment = useCallback<
    UseGuidedLearningAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');

      // Delete response documents in batches of 500 (Firestore batch limit).
      // Read in bounded pages so a session with thousands of responses can't
      // pull the whole subcollection into memory in a single unbounded read.
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          GL_SESSIONS_COLLECTION,
          assignmentId,
          GL_SESSION_RESPONSES_SUBCOLLECTION
        )
      );
      const BATCH_LIMIT = 500;
      for (let i = 0; i < responseDocs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        responseDocs
          .slice(i, i + BATCH_LIMIT)
          .forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }

      // Its own write, and it must land first: once the session goes, no rule can reach it.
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

      // Delete session doc and the per-teacher assignment doc together.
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
      // Wipe visibility flags via deleteField on both docs and clear
      // the revealed-answers map. Per-response `score` / `isCorrect`
      // are left intact: the student app gates on
      // `session.scoreVisibility`, so numbers behind a closed gate are
      // harmless and a re-publish at the same level avoids a multi-
      // batch recompute.
      const batch = writeBatch(db);
      batch.update(assignmentRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        revealedAnswers: deleteField(),
        updatedAt: now,
      });
      batch.update(sessionRef, {
        scoreVisibility: deleteField(),
        // Mirror `scorePublishedAt` removal on the session so the student's
        // `parsePublicationFields` (which requires BOTH fields) doesn't
        // see a stale timestamp lingering after unpublish.
        scorePublishedAt: deleteField(),
        revealedAnswers: deleteField(),
        protection: deleteField(),
      });
      await batch.commit();
      // Publishes since the key moved to each response leave it there; clear it too.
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
      // Belt-and-suspenders against a future caller bypassing the
      // type-level `Exclude<…, 'none'>` (matches Quiz/VA pattern).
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

      // Index steps by id for O(1) grading lookups. `glData.steps` is the
      // canonical set loaded by the caller — `session.publicSteps` strips
      // answer keys for student safety, so we can't grade off the session.
      // Dedupe first-wins (matches createSession) — last-wins can grade against a duplicate's differing correctAnswer.
      const dedupedSteps = dedupeStepsById(glData.steps);
      const stepsById = new Map<string, GuidedLearningStep>();
      for (const s of dedupedSteps) {
        stepsById.set(s.id, s);
      }
      const gradableStepIds = new Set<string>();
      for (const s of dedupedSteps) {
        if (s.question) gradableStepIds.add(s.id);
      }

      // Read responses in bounded pages (limit + documentId cursor) rather
      // than one unbounded `getDocs` so a PLC-shared assignment with
      // thousands of submissions can't pull the whole subcollection in a
      // single read. Grading still visits every response — the page loop
      // only changes how the reads are bounded, not the scoring math.
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          GL_SESSIONS_COLLECTION,
          assignmentId,
          GL_SESSION_RESPONSES_SUBCOLLECTION
        )
      );

      // The key goes on each submitted response, never the session (as Quiz does).
      const revealedAnswers: Record<string, string> | null =
        visibility === 'score-responses-and-answers' ? {} : null;
      if (revealedAnswers) {
        // First-wins, matching the grading dedup above — the revealed answer must match what the student was graded against.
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
      }
      const updates: ResponseUpdate[] = [];
      // Only students already started at publish may get the key when they turn in later.
      const lateRevealIds: string[] = [];
      for (const d of responseDocs) {
        const data = d.data() as GuidedLearningResponse;
        // Answers saved mid-activity aren't a submission until completedAt is set.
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
        // A per-student override still gates what the student sees (resolveResultsVisibility), as in Quiz.
        updates.push({
          ref: d.ref,
          patch: {
            score,
            answers: gradedAnswers,
            revealedAnswers: revealedAnswers ?? deleteField(),
          },
        });
      }

      // First batch carries the assignment + session writes so the
      // visibility flip lands atomically with at least the first chunk
      // of response updates. Subsequent chunks are independent; a
      // re-publish safely overwrites if any chunk fails.
      const MAX_BATCH_WRITES = 400;
      const firstBatch = writeBatch(db);
      firstBatch.update(assignmentRef, {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        // Teacher-only copy the server gives students who submit after this publish.
        revealedAnswers: revealedAnswers ?? deleteField(),
        lateRevealIds: revealedAnswers ? lateRevealIds : deleteField(),
        updatedAt: now,
      });
      const sessionPatch: Record<string, unknown> = {
        scoreVisibility: visibility,
        // Mirror `scorePublishedAt` onto the session so the student's
        // `/my-assignments` row can flip from "Not graded" to
        // "View results". `parsePublicationFields` requires BOTH fields,
        // and the student listener only subscribes to the session doc.
        scorePublishedAt: now,
        // Republishing without protection must not keep a stale one.
        protection: protection ?? deleteField(),
      };
      // Clears a key older publishes left on the session, which any signed-in user can read.
      sessionPatch.revealedAnswers = deleteField();
      firstBatch.update(sessionRef, sessionPatch);

      const firstChunkSize = Math.min(updates.length, MAX_BATCH_WRITES - 2);
      for (let i = 0; i < firstChunkSize; i++) {
        firstBatch.update(updates[i].ref, updates[i].patch);
      }
      await firstBatch.commit();
      let responsesCommitted = firstChunkSize;

      // Mirror Quiz/VA chunked-failure recovery: if a subsequent chunk
      // fails partway, the visibility flag is already flipped — some
      // students will see graded reviews while the remaining responses
      // still carry pre-publish state. Throw a structured error so the
      // caller can tell the teacher "X of Y graded, re-run Publish."
      try {
        for (
          let cursor = firstChunkSize;
          cursor < updates.length;
          cursor += MAX_BATCH_WRITES
        ) {
          const chunk = updates.slice(cursor, cursor + MAX_BATCH_WRITES);
          const chunkBatch = writeBatch(db);
          for (const u of chunk) {
            chunkBatch.update(u.ref, u.patch);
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
          edit: classEdit,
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
