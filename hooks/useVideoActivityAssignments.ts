/**
 * useVideoActivityAssignments hook
 *
 * Manages the per-teacher archive of video-activity assignments. An
 * "assignment" is a single instance of a Video Activity being handed out —
 * it pairs a VideoActivityAssignment document (under
 * /users/{teacherUid}/video_activity_assignments/) with a VideoActivitySession
 * document (under /video_activity_sessions/{sessionId}) 1:1.
 *
 * Mirrors the shape of useQuizAssignments but simplified: Video Activities
 * have no join code and no session-mode variants. PR3 adds PLC sharing
 * (mirroring Quiz's `shareAssignment` / `importSharedAssignment` flows).
 */

import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withVerifiedClassesRetry } from '@/utils/verifiedClassesRefresh';
import { useState, useEffect, useCallback, useRef, useContext } from 'react';
import {
  addDoc,
  collection,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  orderBy,
  runTransaction,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import {
  externalClassIds,
  stageAssignmentClassEdit,
  type AssignmentClassEdit,
} from '@/utils/assignmentClassEdit';
import { AuthContext } from '@/context/AuthContextValue';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import { invalidateSessionViewCount } from './useSessionViewCount';
import {
  callJoinSyncedVideoActivityGroup,
  callLeaveSyncedVideoActivityGroup,
  createSyncedVideoActivityGroup,
  isSyncedVideoActivityGroupParticipant,
  pullSyncedVideoActivityContent,
} from './useSyncedVideoActivityGroups';
import { logError } from '@/utils/logError';
import { resolveAllowAnonymousJoin } from '@/utils/anonymousJoinStamp';
import { importedPlcLinkage } from '@/utils/plc';
import { vaClassPublishPatcher } from '@/utils/studentResultsPublish';
import {
  isLiveVideoActivitySession,
  scoredVideoActivityQuestions,
} from '@/utils/videoActivityLive';
import { dedupeQuestionsById } from '@/utils/videoActivityGrading';
import {
  mirrorPlcAssignmentStatus,
  writePlcAssignmentIndexEntry,
} from './usePlcAssignmentIndex';
import type {
  AssignmentMode,
  PlcAssignmentIndexEntry,
  PlcLinkage,
  ResultsProtection,
  SharedVideoActivityAssignment,
  VideoActivityAssignment,
  VideoActivityAssignmentSettings,
  VideoActivityAssignmentSyncLinkage,
  VideoActivityAssignmentStatus,
  VideoActivityData,
  VideoActivityMetadata,
  VideoActivityMetadataSyncLinkage,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivityScoreVisibility,
  VideoActivitySession,
  VideoActivitySessionOptions,
} from '@/types';
import {
  VA_KEY_DOC_ID,
  VA_KEY_SUBCOLLECTION,
} from '@/utils/videoActivityPublicQuestions';
import {
  buildVideoActivitySessionDoc,
  setVideoActivitySessionDocs,
  type VideoActivitySessionWindow,
} from '@/utils/videoActivitySessionDoc';
import {
  PAGE_PROTECTIONS_FEATURE,
  SCHOOL_PROFILE_FEATURE,
} from '@/utils/pageProtections';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  assignmentLifecyclePatches,
  deriveRunState,
  type AssignmentLifecycleEvent,
} from '@/utils/sessionLifecycle';
import { useSandboxedVideoActivityAssignments } from './useTourSandboxed';
import { useSetAssignmentTargets } from './useSetAssignmentTargets';
import { hasStudentPointers } from '@/utils/studentTargetRef';
import type { PeriodAccessWindowEdits } from '@/utils/assignAvailability';
import { videoActivityAssignBlocker } from '@/utils/activityCompleteness';
import {
  batchUpdateWithPaths,
  periodAccessWrites,
} from '@/utils/periodAccessWrites';
import {
  syncedPlayback,
  videoActivityPlayback,
} from '@/utils/videoActivityClip';
import { librarySharePath } from '@/utils/shareRoutes';

/**
 * Map VA assignment status onto the PLC index's shared `QuizAssignmentStatus`
 * union. The two unions are intentionally identical today; this helper
 * exists so a future schema split (e.g. VA gaining a 'review' phase) only
 * needs one switch to update. Keeps the call sites readable.
 */
function vaStatusToIndexStatus(
  s: VideoActivityAssignmentStatus
): PlcAssignmentIndexEntry['status'] {
  // Both unions are 'active' | 'paused' | 'inactive' today. The compiler
  // catches drift if either side adds a member.
  return s;
}

const VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION = 'video_activity_assignments';
const VIDEO_ACTIVITY_SESSIONS_COLLECTION = 'video_activity_sessions';
const VIDEO_ACTIVITY_METADATA_COLLECTION = 'video_activities';
const SHARED_VA_ASSIGNMENTS_COLLECTION = 'shared_video_activity_assignments';
const RESPONSES_COLLECTION = 'responses';

/** Settings edits for a launched assignment; window and policy keys write only what changed. */
export type VideoAssignmentSettingsPatch =
  Partial<VideoActivityAssignmentSettings> & {
    /** Changed `sessionOptions` keys, written by field path on both docs. */
    sessionOptionEdits?: Partial<VideoActivitySessionOptions>;
    openAt?: number | null;
    closeAt?: number | null;
    dueAt?: number | null;
    /** Per-class due dates by roster id; undefined clears them. */
    dueAtByRosterId?: Record<string, number>;
    /** The same dates by class id for the session; undefined clears them. */
    dueAtByClassId?: Record<string, number>;
    /** Window changes per `periodAccess` row key, written to both docs. */
    periodAccessEdits?: PeriodAccessWindowEdits;
  };

/** Import-mode picker result for shared-VA-assignment paste flows. */
export type SharedVideoActivityImportMode = 'sync' | 'copy';

/**
 * Minimal activity data needed to stand up an assignment. The driveFileId lets
 * downstream views hydrate the full question set from Drive later.
 */
export interface AssignmentActivityRef {
  id: string;
  title: string;
  driveFileId: string;
  youtubeUrl: string;
  clip?: VideoActivityData['clip'];
  notes?: VideoActivityData['notes'];
  questions: VideoActivityData['questions'];
}

export interface UseVideoActivityAssignmentsResult {
  assignments: VideoActivityAssignment[];
  loading: boolean;
  error: string | null;
  /**
   * Create a new assignment + its matching session doc in one batch.
   * Returns the new assignment's id (== sessionId).
   *
   * `classIds` is the list of ClassLink class `sourcedId`s this session is
   * targeted at (Phase 5A multi-class). When non-empty, the session doc
   * stores them on `classIds` (and transitionally mirrors `classIds[0]` to
   * `classId`). `periodNames` is the list of class-period labels available
   * for the post-PIN picker.
   */
  createAssignment: (
    activity: AssignmentActivityRef,
    settings: VideoActivityAssignmentSettings,
    initialStatus?: VideoActivityAssignmentStatus,
    classIds?: string[],
    periodNames?: string[],
    rosterIds?: string[],
    /** Org-wide assignment mode frozen onto the assignment + session.
     *  Defaults to `'submissions'` (preserves pre-feature behavior). */
    mode?: AssignmentMode,
    /** Opens, closes and due date, written on both docs in the create batch. */
    window?: VideoActivitySessionWindow
  ) => Promise<{ id: string }>;
  /** Set both assignment.status and session.status to 'paused' (assignment) / 'ended' (session). */
  pauseAssignment: (assignmentId: string) => Promise<void>;
  /** Resume a paused assignment — assignment='active', session='active'. */
  resumeAssignment: (assignmentId: string) => Promise<void>;
  /** Kills the student URL; preserves responses. assignment='inactive', session='ended'. */
  deactivateAssignment: (assignmentId: string) => Promise<void>;
  /**
   * Re-open a previously deactivated share (view-only mode only). Symmetric
   * to `deactivateAssignment`: flips assignment → 'active' and session →
   * 'active' so the URL works again. Submissions assignments don't expose
   * this affordance; reopening a stale roster is a different UX call.
   *
   * Behaviorally equivalent to `resumeAssignment` today (both call
   * `setStatus` with the same patch). Kept as a separate method so
   * callers can express *intent* — view-only Reactivate from inactive vs.
   * Resume from paused — and so the two can diverge later if Resume needs
   * to preserve, e.g., a paused-at timestamp or pending-question state.
   */
  reactivateAssignment: (assignmentId: string) => Promise<void>;
  /** Permanently delete assignment + session + all responses. */
  deleteAssignment: (assignmentId: string) => Promise<void>;
  /** Retargets an in-progress assignment to new classes on both docs. */
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  /** Update editable settings (className, session toggles, rules, window). */
  updateAssignmentSettings: (
    assignmentId: string,
    patch: VideoAssignmentSettingsPatch
  ) => Promise<void>;
  /**
   * Publish a shared-VA-assignment doc to `/shared_video_activity_assignments/`
   * and (if the source activity has no synced linkage yet) auto-create a
   * canonical group at `/synced_video_activities/{groupId}` so peer importers
   * can pick "Synced" mode. Returns the share URL the teacher copies.
   */
  shareAssignment: (
    assignmentId: string,
    activityData: VideoActivityData
  ) => Promise<string>;
  /**
   * Read-only fetch for a shared-assignment doc. Used by the importer's URL-
   * paste flow to preview the share before committing to copy/sync mode.
   */
  peekSharedAssignment: (
    shareId: string
  ) => Promise<SharedVideoActivityAssignment | null>;
  /**
   * Import a shared-assignment doc into the teacher's library. Mirrors
   * `useQuizAssignments.importSharedAssignment` — runs a copy of the
   * activity into the teacher's Drive, creates a paused local assignment,
   * and (in 'sync' mode) joins the synced group via the Cloud Function.
   *
   * The caller provides:
   *   - `saveActivity`: writes the inlined activity content into Drive
   *     and Firestore metadata (returns the created VideoActivityMetadata).
   *   - `attachSyncLinkage` (sync-mode only): patches the local activity's
   *     metadata with the synced-group linkage so future edits publish.
   */
  importSharedAssignment: (
    shareId: string,
    options: ImportSharedAssignmentOptions
  ) => Promise<{ assignmentId: string; activityId: string }>;
  /**
   * Publish per-student scores for an assignment. Mirrors
   * `useQuizAssignments.publishAssignmentScores`. Grades every response
   * via `gradeVideoActivityAnswer` (handles MA / FIB-with-variants — the
   * Quiz grader's `'MA'` blind spot is irrelevant here), writes the
   * computed `score` + per-answer `isCorrect` flags onto each response,
   * and mirrors the visibility flag onto the assignment + session docs.
   *
   * No level writes an answer key: the VA student app never shows one, so
   * publish clears any `session.revealedAnswers` an older publish left.
   *
   * The signature deliberately excludes `'none'` — use
   * {@link UseVideoActivityAssignmentsResult.unpublishAssignmentScores}
   * for the rollback path, which is a cheap two-write batch that
   * doesn't require fabricating a placeholder `VideoActivityData`.
   */
  publishAssignmentScores: (
    assignmentId: string,
    activityData: VideoActivityData,
    visibility: Exclude<VideoActivityScoreVisibility, 'none'>,
    protection?: ResultsProtection
  ) => Promise<{
    responsesUpdated: number;
    /** The questions scores were computed over (asked ones only in a live session). */
    scoredQuestions: VideoActivityQuestion[];
    /** Teacher-paced run: pushes score only answers the check callable recorded. */
    live: boolean;
  }>;
  /**
   * Revoke published score visibility for an assignment. Clears
   * `scoreVisibility` + `scorePublishedAt` on the assignment doc (via
   * `deleteField()`) and wipes `revealedAnswers` on the mirrored
   * session doc. Already-written per-response `score` / `isCorrect`
   * fields are left intact — student-side rendering gates on
   * `session.scoreVisibility`, and re-publishing safely overwrites
   * them.
   */
  unpublishAssignmentScores: (assignmentId: string) => Promise<void>;
}

export interface ImportSharedAssignmentOptions {
  mode: SharedVideoActivityImportMode;
  /**
   * Persist a fresh copy of the activity content to the importer's Drive +
   * Firestore metadata. Returns the new VideoActivityMetadata so the
   * import flow can attach a sync linkage and create the local assignment.
   */
  saveActivity: (activity: VideoActivityData) => Promise<VideoActivityMetadata>;
  /**
   * Sync-mode only: write `sync.{ groupId, lastSyncedVersion }` onto the
   * importer's local `video_activities/{activityId}` metadata so the editor's
   * save path will publish future edits to the canonical group.
   */
  attachSyncLinkage?: (
    activityId: string,
    linkage: VideoActivityMetadataSyncLinkage
  ) => Promise<void>;
  /** True when the importer belongs to this PLC (checked against their own PLC list). */
  isPlcMember?: (plcId: string) => boolean;
  /** The importer's own view of the live PLC; the share's sheet, name and roster are never kept. */
  livePlcLinkage?: (plcId: string) => PlcLinkage | undefined;
}

/** The settings batch committed and only the student pointer update failed. */
export class PartialSettingsSaveError extends Error {
  constructor(cause: unknown) {
    super('Settings saved; student pointers not updated', { cause });
    this.name = 'PartialSettingsSaveError';
  }
}

export const useVideoActivityAssignments = (
  userId: string | undefined
): UseVideoActivityAssignmentsResult => {
  const [assignments, setAssignments] = useState<VideoActivityAssignment[]>([]);
  const [loading, setLoading] = useState<boolean>(!!userId);
  const [error, setError] = useState<string | null>(null);
  const authContext = useContext(AuthContext);
  const canAccessFeature = authContext?.canAccessFeature;
  const authRef = useRef(authContext);
  useEffect(() => {
    authRef.current = authContext;
  }, [authContext]);
  const tabAwayTimerOn = canAccessFeature?.('tab-away-timer') === true;
  const pageProtectionsOn =
    canAccessFeature?.(PAGE_PROTECTIONS_FEATURE) === true;
  const schoolProfileOn = canAccessFeature?.(SCHOOL_PROFILE_FEATURE) === true;
  const { setAssignmentTargets } = useSetAssignmentTargets();

  // Live mirror of `assignments` so status mutators can look up a
  // PLC linkage by id without re-creating the callback every render
  // (which would churn downstream `useCallback` users). Mirrors the
  // `assignmentsRef` pattern in `useQuizAssignments.ts`. Updated via
  // `useEffect` (not inline in render) to avoid mutating a ref during the
  // render phase (React Compiler / React 19 constraint).
  const assignmentsRef = useRef<VideoActivityAssignment[]>(assignments);
  useEffect(() => {
    assignmentsRef.current = assignments;
  }, [assignments]);

  // Adjust state during render when userId transitions away — avoids the
  // "set-state-in-effect" anti-pattern while still clearing stale data when
  // the user signs out.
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
      collection(db, 'users', userId, VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION),
      orderBy('createdAt', 'desc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setAssignments(
          snap.docs.map(
            (d) => ({ ...d.data(), id: d.id }) as VideoActivityAssignment
          )
        );
        setLoading(false);
      },
      (err) => {
        console.error('[useVideoActivityAssignments] Firestore error:', err);
        setError('Failed to load assignments');
        setLoading(false);
      }
    );
    return unsub;
  }, [userId]);

  const createAssignment = useCallback<
    UseVideoActivityAssignmentsResult['createAssignment']
  >(
    async (
      activity,
      settings,
      initialStatus = 'active',
      classIds,
      periodNames,
      rosterIds,
      mode = 'submissions',
      window
    ) => {
      if (!userId) throw new Error('Not authenticated');
      // An imported question still waiting for its key fails every assign path, not just the widget's.
      if (activity.questions.some((q) => q.needsKey)) {
        const blocker = videoActivityAssignBlocker(activity);
        if (blocker)
          throw new Error(`This activity can't be assigned yet: ${blocker}.`);
      }
      const targetClassIds = classIds ?? [];
      const targetPeriodNames = periodNames ?? [];
      const targetRosterIds = rosterIds ?? [];
      const assignmentId = crypto.randomUUID();
      const now = Date.now();

      const assignment: VideoActivityAssignment = {
        id: assignmentId,
        activityId: activity.id,
        activityTitle: activity.title,
        activityDriveFileId: activity.driveFileId,
        teacherUid: userId,
        status: initialStatus,
        createdAt: now,
        updatedAt: now,
        className: settings.className,
        sessionSettings: settings.sessionSettings,
        ...(settings.sessionOptions
          ? { sessionOptions: settings.sessionOptions }
          : {}),
        ...(settings.scoreVisibility
          ? { scoreVisibility: settings.scoreVisibility }
          : {}),
        ...(settings.periodNames && settings.periodNames.length > 0
          ? { periodNames: settings.periodNames }
          : {}),
        ...(targetRosterIds.length > 0 ? { rosterIds: targetRosterIds } : {}),
        // PLC linkage must persist on the assignment doc so the status
        // mutators (pause / resume / deactivate / reopen) can find the
        // target PLC index entry to mirror onto. Mirrors the quiz path —
        // `useQuizAssignments.createAssignment` spreads `settings.plc`
        // onto its assignment doc the same way.
        ...(settings.plc ? { plc: settings.plc } : {}),
        ...(window?.openAt != null ? { openAt: window.openAt } : {}),
        ...(window?.closeAt != null ? { closeAt: window.closeAt } : {}),
        ...(window?.dueAt != null ? { dueAt: window.dueAt } : {}),
        mode,
      };

      // Session's status is binary — if the assignment is paused or inactive,
      // the session is 'ended' (students can't join/submit). Only an 'active'
      // assignment produces an 'active' session.
      // Stamped so the student app and pinLoginV1 follow each class's join-code building.
      const allowAnonymousJoin = await resolveAllowAnonymousJoin(
        () => authRef.current,
        userId,
        targetRosterIds
      );
      const sessionDocs = buildVideoActivitySessionDoc({
        sessionId: assignmentId,
        activity,
        teacherUid: userId,
        assignmentName: settings.className ?? activity.title,
        settings: settings.sessionSettings,
        sessionOptions: settings.sessionOptions,
        status: initialStatus === 'active' ? 'active' : 'ended',
        now,
        gates: {
          tabAwayTimerOn,
          pageProtectionsOn,
          allowAnonymousJoin,
          schoolProfileOn,
        },
        mode,
        classIds: targetClassIds,
        periodNames: targetPeriodNames,
        rosterIds: targetRosterIds,
        window,
      });

      const district = await sessionDistrictStamp();
      await withVerifiedClassesRetry(userId, targetClassIds.length > 0, () => {
        const batch = writeBatch(db);
        batch.set(
          doc(
            db,
            'users',
            userId,
            VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
            assignmentId
          ),
          assignment
        );
        setVideoActivitySessionDocs(batch, db, sessionDocs, district);
        return batch.commit();
      });

      // PLC dashboard index: when this VA assignment opts into PLC mode,
      // record a snapshot under `plcs/{plcId}/assignment_index` so every
      // teammate sees it on the PLC Dashboard's PLC Assignments tab
      // alongside quiz entries. Fire-and-forget — the helper has its own
      // try/catch and never rejects, so the canonical commit returns
      // immediately. Mirrors the quiz path in `useQuizAssignments`.
      if (settings.plc) {
        const current = auth.currentUser;
        const ownerName = current?.displayName ?? '';
        const ownerEmail = (current?.email ?? '').toLowerCase();
        void writePlcAssignmentIndexEntry(settings.plc.id, {
          id: assignmentId,
          kind: 'video-activity',
          ownerUid: userId,
          ownerName,
          ownerEmail,
          title: activity.title,
          sheetUrl: settings.plc.sheetUrl ?? '',
          status: vaStatusToIndexStatus(initialStatus),
          createdAt: now,
        });
      }

      return { id: assignmentId };
    },
    [userId, tabAwayTimerOn, pageProtectionsOn, schoolProfileOn]
  );

  const setStatus = useCallback(
    async (
      assignmentId: string,
      event: AssignmentLifecycleEvent
    ): Promise<void> => {
      if (!userId) throw new Error('Not authenticated');
      const assignmentRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(
        db,
        VIDEO_ACTIVITY_SESSIONS_COLLECTION,
        assignmentId
      );
      const patches = await runTransaction(db, async (tx) => {
        const [assignmentSnap, sessionSnap] = await Promise.all([
          tx.get(assignmentRef),
          tx.get(sessionRef),
        ]);
        const session = sessionSnap.data() as { status?: unknown } | undefined;
        const assignment = assignmentSnap.data() as
          { status?: unknown } | undefined;
        // A stale Pause or Resume must not reopen or re-pause a run that has ended.
        const ended = session
          ? deriveRunState('videoActivity', {
              status: session.status,
              assignmentStatus: assignment?.status,
            })?.phase === 'ended'
          : false;
        if (ended && (event.type === 'pause' || event.type === 'resume')) {
          return null;
        }
        const next = assignmentLifecyclePatches(
          'videoActivity',
          event,
          Date.now()
        );
        tx.update(assignmentRef, next.assignment);
        tx.update(sessionRef, next.session);
        return next;
      });
      if (!patches) return;
      const assignmentStatus: VideoActivityAssignmentStatus =
        patches.assignmentStatus;

      // Mirror status onto the PLC index entry when this assignment
      // participates in a PLC. Fire-and-forget — the canonical batch
      // commit above is the primary write; a mirror failure is logged
      // by the helper and doesn't reject. The lookup goes through the
      // ref mirror because `setStatus` is referenced by stable
      // callbacks (`pauseAssignment` etc.) and we don't want to churn
      // those callbacks every time `assignments` changes.
      const live = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (live?.plc) {
        void mirrorPlcAssignmentStatus(
          live.plc.id,
          assignmentId,
          vaStatusToIndexStatus(assignmentStatus)
        );
      } else if (!live) {
        // Edge case: status mutation called before the snapshot has
        // landed (rapid programmatic flow after createAssignment, or
        // ref synced lazily). Log so the rare "stranded paused VA on
        // PLC dashboard" symptom is observable in production — without
        // this signal the silent no-op below is invisible. Reviewer
        // flag from PR #1593 silent-failure hunt.
        logError(
          'useVideoActivityAssignments.setStatus.assignmentMissing',
          new Error(`No live assignment ${assignmentId} in ref`),
          { assignmentId, assignmentStatus }
        );
      }
    },
    [userId]
  );

  const pauseAssignment = useCallback<
    UseVideoActivityAssignmentsResult['pauseAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'pause' });
    },
    [setStatus]
  );

  const resumeAssignment = useCallback<
    UseVideoActivityAssignmentsResult['resumeAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'resume' });
    },
    [setStatus]
  );

  const deactivateAssignment = useCallback<
    UseVideoActivityAssignmentsResult['deactivateAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'end' });
    },
    [setStatus]
  );

  const reactivateAssignment = useCallback<
    UseVideoActivityAssignmentsResult['reactivateAssignment']
  >(
    async (assignmentId) => {
      await setStatus(assignmentId, { type: 'reopen' });
      // Drop any cached view count so the Shared row re-issues the
      // aggregation query on next mount; the cache is module-scoped and
      // would otherwise hold the pre-Closed count forever.
      invalidateSessionViewCount('video_activity_sessions', assignmentId);
    },
    [setStatus]
  );

  const deleteAssignment = useCallback<
    UseVideoActivityAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');

      // Delete all response documents first (batched). Read in bounded pages
      // so a session with thousands of responses can't pull the whole
      // subcollection into memory in a single unbounded read.
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          VIDEO_ACTIVITY_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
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

      // Delete the key, session and assignment docs in one batch
      const batch = writeBatch(db);
      batch.delete(
        doc(
          db,
          VIDEO_ACTIVITY_SESSIONS_COLLECTION,
          assignmentId,
          VA_KEY_SUBCOLLECTION,
          VA_KEY_DOC_ID
        )
      );
      batch.delete(doc(db, VIDEO_ACTIVITY_SESSIONS_COLLECTION, assignmentId));
      batch.delete(
        doc(
          db,
          'users',
          userId,
          VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
          assignmentId
        )
      );
      await batch.commit();
    },
    [userId]
  );

  const updateAssignmentSettings = useCallback<
    UseVideoActivityAssignmentsResult['updateAssignmentSettings']
  >(
    async (assignmentId, patch) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const {
        sessionOptionEdits,
        periodAccessEdits,
        dueAtByClassId: _byClass,
        ...settings
      } = patch;
      const rowWrites = periodAccessWrites(undefined, periodAccessEdits);
      const optionPaths = Object.fromEntries(
        Object.entries(sessionOptionEdits ?? {}).map(([key, value]) => [
          `sessionOptions.${key}`,
          value ?? null,
        ])
      );
      const batch = writeBatch(db);
      const assignmentRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const assignmentPatch = {
        ...settings,
        ...optionPaths,
        updatedAt: now,
      } as Record<string, unknown>;
      if ('dueAtByRosterId' in patch)
        assignmentPatch.dueAtByRosterId =
          patch.dueAtByRosterId ?? deleteField();
      batchUpdateWithPaths(batch, assignmentRef, assignmentPatch, rowWrites);
      // Mirror student-visible changes to the session doc so an in-flight
      // join picks them up on next visit. We propagate:
      //   - sessionSettings (player behavior — autoPlay, etc.)
      //   - sessionOptions (assignment policy — feedback, attempts, scoring)
      //   - className (rendered in the post-PIN picker as `assignmentName`)
      //   - periodNames (drive the period selector)
      //   - the open/close/due window (/my-assignments reads it off the session)
      const sessionPatch: Record<string, unknown> = { ...optionPaths };
      if (patch.sessionSettings) sessionPatch.settings = patch.sessionSettings;
      if (patch.sessionOptions)
        sessionPatch.sessionOptions = patch.sessionOptions;
      if (patch.className !== undefined)
        sessionPatch.assignmentName = patch.className;
      if (patch.periodNames !== undefined)
        sessionPatch.periodNames = patch.periodNames;
      if ('openAt' in patch) sessionPatch.openAt = patch.openAt ?? null;
      if ('closeAt' in patch) sessionPatch.closeAt = patch.closeAt ?? null;
      if ('dueAt' in patch) sessionPatch.dueAt = patch.dueAt ?? null;
      if ('dueAtByClassId' in patch)
        sessionPatch.dueAtByClassId = patch.dueAtByClassId ?? deleteField();
      if (Object.keys(sessionPatch).length > 0 || rowWrites.length > 0) {
        // Tag the write with the originating user so a future bidirectional
        // edit flow (e.g. PLC sync) can suppress echoes back to the writer.
        // Currently teacher-only, so the field is informational; once PR3
        // adds shared sync this is the hook for echo prevention.
        sessionPatch.updatedBy = userId;
        batchUpdateWithPaths(
          batch,
          doc(db, VIDEO_ACTIVITY_SESSIONS_COLLECTION, assignmentId),
          sessionPatch,
          rowWrites
        );
      }
      await viewAsDirectSave(
        assignmentRef,
        [
          ...Object.keys(settings),
          ...(sessionOptionEdits ? ['sessionOptions'] : []),
          ...(rowWrites.length > 0 ? ['periodAccess'] : []),
          'updatedAt',
        ],
        () => batch.commit()
      );
      // Accommodated and skipped students read the window off their own pointer doc.
      const pointerWindow: {
        openAt?: number | null;
        closeAt?: number | null;
        dueAt?: number | null;
      } = {};
      if ('openAt' in patch) pointerWindow.openAt = patch.openAt ?? null;
      if ('closeAt' in patch) pointerWindow.closeAt = patch.closeAt ?? null;
      if ('dueAt' in patch) pointerWindow.dueAt = patch.dueAt ?? null;
      const stored = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (
        Object.keys(pointerWindow).length > 0 &&
        stored &&
        hasStudentPointers(stored)
      ) {
        try {
          await setAssignmentTargets({
            assignmentId,
            kind: 'video-activity',
            sessionId: assignmentId,
            targetMode: stored.targetMode,
            add: [],
            remove: [],
            overridesBySourcedId: {},
            window: pointerWindow,
          });
        } catch (cause) {
          throw new PartialSettingsSaveError(cause);
        }
      }
    },
    [userId, setAssignmentTargets]
  );

  const setAssignmentClasses = useCallback<
    UseVideoActivityAssignmentsResult['setAssignmentClasses']
  >(
    async (assignmentId, classEdit) => {
      if (!userId) throw new Error('Not authenticated');
      const assignmentRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(
        db,
        VIDEO_ACTIVITY_SESSIONS_COLLECTION,
        assignmentId
      );
      const session = await getDoc(sessionRef);
      const commitEdit = () => {
        const batch = writeBatch(db);
        stageAssignmentClassEdit(batch, {
          assignmentRef,
          sessionRef,
          keepClassIds: externalClassIds(session.data()?.classIds as unknown[]),
          currentSession: session.data(),
          edit: classEdit,
          now: Date.now(),
          assignmentPeriodNames: true,
          sessionFields: ['classId', 'periodNames', 'classPeriodByClassId'],
        });
        return batch.commit();
      };
      await viewAsDirectSave(assignmentRef, ['rosterIds', 'periodNames'], () =>
        withVerifiedClassesRetry(
          userId,
          classEdit.classIds.length > 0,
          commitEdit
        )
      );
    },
    [userId]
  );

  /**
   * Publish a shared-VA-assignment doc + auto-create a synced group if the
   * source activity has none yet. Mirrors `useQuizAssignments.shareAssignment`
   * but scoped to VA's parallel collections. The local activity metadata gets
   * its `sync` field patched in place so the editor's save path can publish
   * future edits to peers.
   */
  const shareAssignment = useCallback<
    UseVideoActivityAssignmentsResult['shareAssignment']
  >(
    async (assignmentId, activityData) => {
      if (!userId) throw new Error('Not authenticated');
      const assignmentRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const snap = await getDoc(assignmentRef);
      if (!snap.exists()) throw new Error('Assignment not found');
      const assignment = snap.data() as VideoActivityAssignment;

      const metaRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_METADATA_COLLECTION,
        assignment.activityId
      );
      const metaSnap = await getDoc(metaRef);
      if (!metaSnap.exists()) {
        throw new Error(
          'Source activity is missing from your library — cannot share.'
        );
      }
      const meta = metaSnap.data() as VideoActivityMetadata;

      // Sync-mode plumbing: every share carries a `syncGroupId` so the
      // importer's mode picker can offer Synced. If the source is already
      // part of a group, reuse it; otherwise mint a fresh group with the
      // sharer as the sole participant.
      let syncGroupId = meta.sync?.groupId;
      // Track whether we just minted the linkage so the rollback path knows
      // whether to clear it. If the source already had a `sync.groupId` we
      // leave it alone on rollback — that linkage predates this share call.
      let mintedLinkage = false;
      // A group the sharer has since left can't be offered as Synced; share as a copy.
      let shareSyncGroupId: string | undefined = syncGroupId;
      if (
        syncGroupId &&
        !(await isSyncedVideoActivityGroupParticipant(syncGroupId, userId))
      ) {
        shareSyncGroupId = undefined;
      }
      if (!syncGroupId) {
        syncGroupId = crypto.randomUUID();
        shareSyncGroupId = syncGroupId;
        await createSyncedVideoActivityGroup({
          groupId: syncGroupId,
          uid: userId,
          title: activityData.title,
          youtubeUrl: activityData.youtubeUrl,
          questions: activityData.questions,
          clip: activityData.clip,
          notes: activityData.notes,
          ...(assignment.plc?.id ? { plcId: assignment.plc.id } : {}),
        });
        await updateDoc(metaRef, {
          sync: { groupId: syncGroupId, lastSyncedVersion: 1 },
        });
        mintedLinkage = true;
      }

      const payload: Omit<SharedVideoActivityAssignment, 'id'> = {
        title: activityData.title,
        youtubeUrl: activityData.youtubeUrl,
        ...videoActivityPlayback(activityData),
        questions: activityData.questions,
        createdAt: activityData.createdAt,
        updatedAt: activityData.updatedAt,
        assignmentSettings: {
          className: assignment.className,
          sessionSettings: assignment.sessionSettings,
          ...(assignment.sessionOptions
            ? { sessionOptions: assignment.sessionOptions }
            : {}),
          ...(assignment.scoreVisibility
            ? { scoreVisibility: assignment.scoreVisibility }
            : {}),
          ...(assignment.periodNames && assignment.periodNames.length > 0
            ? { periodNames: assignment.periodNames }
            : {}),
          ...(assignment.periodName
            ? { periodName: assignment.periodName }
            : {}),
          ...(assignment.teacherName
            ? { teacherName: assignment.teacherName }
            : {}),
          ...(assignment.plc ? { plc: assignment.plc } : {}),
        },
        originalAuthor: userId,
        sharedAt: Date.now(),
        ...(shareSyncGroupId ? { syncGroupId: shareSyncGroupId } : {}),
      };
      // Best-effort rollback: if `addDoc` fails AFTER we've minted the
      // synced-group linkage, clear the local metadata patch so the
      // teacher's library doesn't carry a sync linkage to a group with no
      // matching share doc. Non-rollback (rethrow original) on cleanup
      // failure — we can't do better than logging.
      let ref;
      try {
        ref = await addDoc(collection(db, SHARED_VA_ASSIGNMENTS_COLLECTION), {
          ...payload,
          ...(await sessionDistrictStamp()),
        });
      } catch (err) {
        if (mintedLinkage) {
          try {
            // Use `deleteField()` rather than `null` — Firestore would
            // otherwise persist a literal `null` and any reader using
            // `'sync' in meta` (or serialization) would see a phantom field
            // that no longer points anywhere.
            await updateDoc(metaRef, { sync: deleteField() });
          } catch (rollbackErr) {
            logError(
              'useVideoActivityAssignments.shareAssignment.rollback',
              rollbackErr,
              { assignmentId, syncGroupId }
            );
          }
        }
        throw err;
      }
      return `${window.location.origin}${librarySharePath('videoActivity', ref.id)}`;
    },
    [userId]
  );

  const readSharedAssignment = useCallback(
    async (shareId: string): Promise<SharedVideoActivityAssignment | null> => {
      const snap = await getDoc(
        doc(db, SHARED_VA_ASSIGNMENTS_COLLECTION, shareId)
      );
      if (!snap.exists()) return null;
      return {
        id: shareId,
        ...(snap.data() as Omit<SharedVideoActivityAssignment, 'id'>),
      };
    },
    []
  );

  /** Read-only peek for the importer's URL-paste preview. */
  const peekSharedAssignment = useCallback<
    UseVideoActivityAssignmentsResult['peekSharedAssignment']
  >(
    async (shareId) => {
      const shared = await readSharedAssignment(shareId);
      if (!shared?.syncGroupId) return shared;
      // Hide Synced when the share's author has left the group; joining would be refused.
      const offerSync = await isSyncedVideoActivityGroupParticipant(
        shared.syncGroupId,
        shared.originalAuthor
      );
      if (offerSync) return shared;
      const { syncGroupId: _left, ...copyOnly } = shared;
      return copyOnly;
    },
    [readSharedAssignment]
  );

  /**
   * Import a shared-VA-assignment into the local library. Forks the read-side
   * of `useQuizAssignments.importSharedAssignment`. The flow:
   *   1. Fetch the share doc.
   *   2. Save a fresh copy of the activity into the importer's Drive +
   *      Firestore metadata (caller-supplied `saveActivity`).
   *   3. (sync mode) Join the synced group via the Cloud Function and patch
   *      local metadata with the linkage.
   *   4. Create a paused local assignment seeded from the shared settings —
   *      with originator-only fields cleared (teacherName, periodName) so
   *      the importer doesn't masquerade as the original author.
   */
  const importSharedAssignment = useCallback<
    UseVideoActivityAssignmentsResult['importSharedAssignment']
  >(
    async (shareId, options) => {
      if (!userId) throw new Error('Not authenticated');
      const sharedDoc = await readSharedAssignment(shareId);
      if (!sharedDoc) {
        throw new Error('Shared video activity not found.');
      }

      // 1) Sync mode FIRST — join the synced group and pull the canonical
      // content BEFORE we save the activity. This guarantees the local
      // replica matches the live group at join time; the share doc's
      // inlined content can be stale relative to the canonical (peers
      // edit the canonical via the publish transaction; the share doc is
      // a snapshot from the moment the originator clicked Share).
      let syncedFromLinkage: VideoActivityAssignmentSyncLinkage | undefined;
      let canonicalContent: {
        title: string;
        youtubeUrl: string;
        questions: typeof sharedDoc.questions;
        playback: ReturnType<typeof syncedPlayback>;
      } | null = null;
      if (options.mode === 'sync' && sharedDoc.syncGroupId) {
        try {
          const joinResult = await callJoinSyncedVideoActivityGroup(shareId);
          const canonical = await pullSyncedVideoActivityContent(
            joinResult.groupId
          );
          canonicalContent = {
            title: canonical.title,
            youtubeUrl: canonical.youtubeUrl,
            questions: canonical.questions,
            playback: syncedPlayback(canonical, sharedDoc),
          };
          syncedFromLinkage = {
            groupId: joinResult.groupId,
            syncedVersion: canonical.version,
          };
        } catch (err) {
          // Best-effort leave: if the join itself failed there's nothing
          // to leave; if it succeeded but the pull failed, leave so the
          // importer doesn't accumulate orphan participation. Either way,
          // rethrow so the caller knows the import didn't run.
          if (sharedDoc.syncGroupId) {
            await callLeaveSyncedVideoActivityGroup(
              sharedDoc.syncGroupId
            ).catch((leaveErr) =>
              logError(
                'useVideoActivityAssignments.importSharedAssignment.rollbackJoin',
                leaveErr,
                { shareId }
              )
            );
          }
          throw err;
        }
      }

      // 2) Save activity content into the importer's library — using the
      // canonical content when sync mode succeeded, otherwise the share
      // doc's inline snapshot for copy mode.
      const importedActivity: VideoActivityData = {
        id: crypto.randomUUID(),
        title: canonicalContent?.title ?? sharedDoc.title,
        youtubeUrl: canonicalContent?.youtubeUrl ?? sharedDoc.youtubeUrl,
        ...(canonicalContent?.playback ?? videoActivityPlayback(sharedDoc)),
        questions: canonicalContent?.questions ?? sharedDoc.questions,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      // From here onward, every failure must roll back the synced-group
      // join (if any) so the importer doesn't end up as a participant in
      // a group with no corresponding local assignment. Single try block
      // wrapping save → attach → create covers all three failure points.
      const rollbackLeave = async (rollbackErrCtx: string): Promise<void> => {
        if (!syncedFromLinkage) return;
        await callLeaveSyncedVideoActivityGroup(
          syncedFromLinkage.groupId
        ).catch((leaveErr) => logError(rollbackErrCtx, leaveErr, { shareId }));
      };

      try {
        const savedMeta = await options.saveActivity(importedActivity);

        if (syncedFromLinkage && options.attachSyncLinkage) {
          await options.attachSyncLinkage(savedMeta.id, {
            groupId: syncedFromLinkage.groupId,
            lastSyncedVersion: syncedFromLinkage.syncedVersion,
          });
        }

        // 3) Create the local assignment, paused. Originator-only fields
        // cleared: teacherName + periodName (which encode the original
        // author's identity / single-class targeting). PLC linkage is kept
        // only for a verified member of that PLC.
        const sourceSettings = sharedDoc.assignmentSettings;
        const livePlc =
          sourceSettings.plc && options.isPlcMember?.(sourceSettings.plc.id)
            ? options.livePlcLinkage?.(sourceSettings.plc.id)
            : undefined;
        const importedPlc = livePlc
          ? importedPlcLinkage(livePlc, sourceSettings.plc)
          : undefined;
        const importedSettings: VideoActivityAssignmentSettings = {
          className: sourceSettings.className,
          sessionSettings: sourceSettings.sessionSettings,
          ...(sourceSettings.sessionOptions
            ? { sessionOptions: sourceSettings.sessionOptions }
            : {}),
          ...(sourceSettings.scoreVisibility
            ? { scoreVisibility: sourceSettings.scoreVisibility }
            : {}),
          ...(sourceSettings.periodNames &&
          sourceSettings.periodNames.length > 0
            ? { periodNames: sourceSettings.periodNames }
            : {}),
          ...(importedPlc ? { plc: importedPlc } : {}),
          ...(syncedFromLinkage ? { sync: syncedFromLinkage } : {}),
        };
        const created = await createAssignment(
          {
            id: savedMeta.id,
            title: savedMeta.title,
            driveFileId: savedMeta.driveFileId,
            youtubeUrl: savedMeta.youtubeUrl,
            ...videoActivityPlayback(importedActivity),
            questions: importedActivity.questions,
          },
          importedSettings,
          'paused'
        );
        return { assignmentId: created.id, activityId: savedMeta.id };
      } catch (err) {
        await rollbackLeave(
          'useVideoActivityAssignments.importSharedAssignment.rollbackSaveOrCreate'
        );
        throw err;
      }
    },
    [userId, readSharedAssignment, createAssignment]
  );

  const unpublishAssignmentScores = useCallback<
    UseVideoActivityAssignmentsResult['unpublishAssignmentScores']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');
      const now = Date.now();
      const assignmentRef = doc(
        db,
        'users',
        userId,
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(
        db,
        VIDEO_ACTIVITY_SESSIONS_COLLECTION,
        assignmentId
      );
      // Wipe visibility flags via deleteField on both docs (so the
      // "unpublished" and "never published" states share a single
      // shape on disk) and clear the revealed-answers map. Per-response
      // `score` / `isCorrect` are left intact — student-side rendering
      // gates on `session.scoreVisibility`, and re-publishing safely
      // overwrites them.
      const batch = writeBatch(db);
      batch.update(assignmentRef, {
        scoreVisibility: deleteField(),
        scorePublishedAt: deleteField(),
        updatedAt: now,
      });
      batch.update(sessionRef, {
        scoreVisibility: deleteField(),
        revealedAnswers: deleteField(),
        protection: deleteField(),
      });
      await batch.commit();
    },
    [userId]
  );

  const publishAssignmentScores = useCallback<
    UseVideoActivityAssignmentsResult['publishAssignmentScores']
  >(
    async (assignmentId, activityData, visibility, protection) => {
      if (!userId) throw new Error('Not authenticated');
      // Belt-and-suspenders against a future caller that bypasses the
      // type-level `Exclude<…, 'none'>` (see Quiz hook for the same
      // assert and rationale).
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
        VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
        assignmentId
      );
      const sessionRef = doc(
        db,
        VIDEO_ACTIVITY_SESSIONS_COLLECTION,
        assignmentId
      );

      const sessionSnap = await getDoc(sessionRef);
      const sessionData = sessionSnap.data() as
        Partial<VideoActivitySession> | undefined;
      const scoredQuestions = scoredVideoActivityQuestions(
        sessionData,
        dedupeQuestionsById(activityData.questions)
      );
      const live = isLiveVideoActivitySession(sessionData);
      const publishPatch = vaClassPublishPatcher(
        sessionData,
        activityData.questions,
        visibility,
        now
      );

      // Read responses in bounded pages (limit + documentId cursor) rather
      // than one unbounded `getDocs` so a PLC-shared assignment with
      // thousands of submissions can't pull the whole subcollection in a
      // single read. Grading still visits every response — the page loop
      // only changes how the reads are bounded, not the scoring math.
      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          VIDEO_ACTIVITY_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );

      interface ResponseUpdate {
        ref: ReturnType<typeof doc>;
        patch: Record<string, unknown>;
      }
      const updates: ResponseUpdate[] = [];
      for (const d of responseDocs) {
        const data = d.data() as VideoActivityResponse;
        updates.push({
          ref: d.ref,
          patch: publishPatch(data, d.id),
        });
      }

      const MAX_BATCH_WRITES = 400;
      const firstBatch = writeBatch(db);
      firstBatch.update(assignmentRef, {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        updatedAt: now,
      });
      const sessionPatch: Record<string, unknown> = {
        scoreVisibility: visibility,
        // Republishing without protection must not keep a stale one.
        protection: protection ?? deleteField(),
        // Students never see a VA answer key, so keep it off the readable session and clear an older publish's copy.
        revealedAnswers: deleteField(),
      };
      firstBatch.update(sessionRef, sessionPatch);

      // 2 writes already consumed (assignment + session); fill the rest
      // of the first batch with response updates so the visibility flip
      // is atomic with at least the first chunk of grades.
      const firstChunkSize = Math.min(updates.length, MAX_BATCH_WRITES - 2);
      for (let i = 0; i < firstChunkSize; i++) {
        firstBatch.update(updates[i].ref, updates[i].patch);
      }
      await firstBatch.commit();
      let responsesCommitted = firstChunkSize;

      // Mirror Quiz's chunked-failure recovery: if a subsequent chunk
      // fails partway, the visibility flag is already flipped — students
      // will see graded responses while ungraded ones still carry
      // pre-publish state. Throw a structured error the caller can
      // surface verbatim so the teacher knows to re-run Publish.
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

      return { responsesUpdated: updates.length, scoredQuestions, live };
    },
    [userId]
  );

  return useSandboxedVideoActivityAssignments({
    assignments,
    loading,
    error,
    createAssignment,
    pauseAssignment,
    resumeAssignment,
    deactivateAssignment,
    reactivateAssignment,
    deleteAssignment,
    updateAssignmentSettings,
    setAssignmentClasses,
    shareAssignment,
    peekSharedAssignment,
    importSharedAssignment,
    publishAssignmentScores,
    unpublishAssignmentScores,
  });
};
