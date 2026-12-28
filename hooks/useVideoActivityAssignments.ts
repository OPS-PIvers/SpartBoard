import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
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
  issuedClassEdit,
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
import {
  PLC_VIDEO_RESULTS_FEATURE,
  videoActivityPlcLink,
  videoActivityPlcSessionFields,
  type VideoActivityPlcLink,
} from '@/utils/plcVideoResults';
import { vaClassPublishPatcher } from '@/utils/studentResultsPublish';
import {
  vaGradeDoc,
  vaGradeRef,
  type VaGradeDoc,
} from '@/utils/videoActivityGradeDocs';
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
  AssignmentWindowFields,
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

async function videoActivityPlcLinkFor(
  userId: string,
  assignmentId: string,
  plcId: string,
  now: number
): Promise<VideoActivityPlcLink | undefined> {
  const assignmentSnap = await getDoc(
    doc(
      db,
      'users',
      userId,
      VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION,
      assignmentId
    )
  );
  const activityId = (
    assignmentSnap.data() as Partial<VideoActivityAssignment> | undefined
  )?.activityId;
  if (!activityId) return undefined;
  const metaSnap = await getDoc(
    doc(db, 'users', userId, VIDEO_ACTIVITY_METADATA_COLLECTION, activityId)
  );
  const meta = metaSnap.data() as Partial<VideoActivityMetadata> | undefined;
  return videoActivityPlcLink({
    plcId,
    syncGroupId: meta?.sync?.groupId,
    activityId,
    now,
  });
}

function vaStatusToIndexStatus(
  s: VideoActivityAssignmentStatus
): PlcAssignmentIndexEntry['status'] {
  return s;
}

const VIDEO_ACTIVITY_ASSIGNMENTS_COLLECTION = 'video_activity_assignments';
const VIDEO_ACTIVITY_SESSIONS_COLLECTION = 'video_activity_sessions';
const VIDEO_ACTIVITY_METADATA_COLLECTION = 'video_activities';
const SHARED_VA_ASSIGNMENTS_COLLECTION = 'shared_video_activity_assignments';
const RESPONSES_COLLECTION = 'responses';

export type VideoAssignmentSettingsPatch = AssignmentWindowFields &
  Partial<VideoActivityAssignmentSettings> & {
    sessionOptionEdits?: Partial<VideoActivitySessionOptions>;
    dueAtByRosterId?: Record<string, number>;
    dueAtByClassId?: Record<string, number>;
    periodAccessEdits?: PeriodAccessWindowEdits;
  };

export type SharedVideoActivityImportMode = 'sync' | 'copy';

export interface AssignmentActivityRef {
  id: string;
  title: string;
  driveFileId: string;
  youtubeUrl: string;
  clip?: VideoActivityData['clip'];
  notes?: VideoActivityData['notes'];
  questions: VideoActivityData['questions'];
  syncGroupId?: string;
}

export interface UseVideoActivityAssignmentsResult {
  assignments: VideoActivityAssignment[];
  loading: boolean;
  error: string | null;
  createAssignment: (
    activity: AssignmentActivityRef,
    settings: VideoActivityAssignmentSettings,
    initialStatus?: VideoActivityAssignmentStatus,
    classIds?: string[],
    periodNames?: string[],
    rosterIds?: string[],
    mode?: AssignmentMode,
    window?: VideoActivitySessionWindow
  ) => Promise<{ id: string }>;
  pauseAssignment: (assignmentId: string) => Promise<void>;
  resumeAssignment: (assignmentId: string) => Promise<void>;
  deactivateAssignment: (assignmentId: string) => Promise<void>;
  reactivateAssignment: (assignmentId: string) => Promise<void>;
  deleteAssignment: (assignmentId: string) => Promise<void>;
  setAssignmentClasses: (
    assignmentId: string,
    edit: AssignmentClassEdit
  ) => Promise<void>;
  updateAssignmentSettings: (
    assignmentId: string,
    patch: VideoAssignmentSettingsPatch
  ) => Promise<void>;
  shareAssignment: (
    assignmentId: string,
    activityData: VideoActivityData
  ) => Promise<string>;
  peekSharedAssignment: (
    shareId: string
  ) => Promise<SharedVideoActivityAssignment | null>;
  importSharedAssignment: (
    shareId: string,
    options: ImportSharedAssignmentOptions
  ) => Promise<{ assignmentId: string; activityId: string }>;
  publishAssignmentScores: (
    assignmentId: string,
    activityData: VideoActivityData,
    visibility: Exclude<VideoActivityScoreVisibility, 'none'>,
    protection?: ResultsProtection
  ) => Promise<{
    responsesUpdated: number;
    scoredQuestions: VideoActivityQuestion[];
    live: boolean;
  }>;
  unpublishAssignmentScores: (assignmentId: string) => Promise<void>;
}

export interface ImportSharedAssignmentOptions {
  mode: SharedVideoActivityImportMode;
  saveActivity: (activity: VideoActivityData) => Promise<VideoActivityMetadata>;
  attachSyncLinkage?: (
    activityId: string,
    linkage: VideoActivityMetadataSyncLinkage
  ) => Promise<void>;
  isPlcMember?: (plcId: string) => boolean;
  livePlcLinkage?: (plcId: string) => PlcLinkage | undefined;
}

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
  const plcVideoResultsOn =
    canAccessFeature?.(PLC_VIDEO_RESULTS_FEATURE) === true;
  const { setAssignmentTargets } = useSetAssignmentTargets();

  const assignmentsRef = useRef<VideoActivityAssignment[]>(assignments);
  useEffect(() => {
    assignmentsRef.current = assignments;
  }, [assignments]);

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
        ...(settings.plc ? { plc: settings.plc } : {}),
        ...(window?.openAt != null ? { openAt: window.openAt } : {}),
        ...(window?.closeAt != null ? { closeAt: window.closeAt } : {}),
        ...(window?.dueAt != null ? { dueAt: window.dueAt } : {}),
        mode,
      };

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
        plcLink: plcVideoResultsOn
          ? videoActivityPlcLink({
              plcId: settings.plc?.id,
              syncGroupId: activity.syncGroupId,
              activityId: activity.id,
              now,
            })
          : undefined,
      });

      const issued = {
        ...sessionDocs,
        session: await withIssuedClassIds(sessionDocs.session),
      };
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
        setVideoActivitySessionDocs(batch, db, issued, district);
        return batch.commit();
      });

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
    [
      userId,
      tabAwayTimerOn,
      pageProtectionsOn,
      schoolProfileOn,
      plcVideoResultsOn,
    ]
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

      const live = assignmentsRef.current.find((a) => a.id === assignmentId);
      if (live?.plc) {
        void mirrorPlcAssignmentStatus(
          live.plc.id,
          assignmentId,
          vaStatusToIndexStatus(assignmentStatus)
        );
      } else if (!live) {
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
      invalidateSessionViewCount('video_activity_sessions', assignmentId);
    },
    [setStatus]
  );

  const deleteAssignment = useCallback<
    UseVideoActivityAssignmentsResult['deleteAssignment']
  >(
    async (assignmentId) => {
      if (!userId) throw new Error('Not authenticated');

      const responseDocs = await readAllDocsPaged(
        collection(
          db,
          VIDEO_ACTIVITY_SESSIONS_COLLECTION,
          assignmentId,
          RESPONSES_COLLECTION
        )
      );
      const BATCH_LIMIT = 250;
      for (let i = 0; i < responseDocs.length; i += BATCH_LIMIT) {
        const batch = writeBatch(db);
        responseDocs.slice(i, i + BATCH_LIMIT).forEach((d) => {
          batch.delete(d.ref);
          batch.delete(vaGradeRef(assignmentId, d.id));
        });
        await batch.commit();
      }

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
      const clearingPlc = 'plc' in patch && patch.plc === undefined;
      if (clearingPlc) assignmentPatch.plc = deleteField();
      batchUpdateWithPaths(batch, assignmentRef, assignmentPatch, rowWrites);
      const sessionPatch: Record<string, unknown> = { ...optionPaths };
      if (clearingPlc) {
        sessionPatch.plcId = deleteField();
        sessionPatch.syncGroupId = deleteField();
        sessionPatch.plcLinkedAt = deleteField();
      } else if (patch.plc && plcVideoResultsOn) {
        Object.assign(
          sessionPatch,
          videoActivityPlcSessionFields(
            await videoActivityPlcLinkFor(
              userId,
              assignmentId,
              patch.plc.id,
              now
            )
          )
        );
      }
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
        sessionPatch.dueAtByClassId = patch.dueAtByClassId
          ? (await withIssuedClassIds({ dueAtByClassId: patch.dueAtByClassId }))
              .dueAtByClassId
          : deleteField();
      if (Object.keys(sessionPatch).length > 0 || rowWrites.length > 0) {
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
      const pointerWindow: AssignmentWindowFields = {};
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
    [userId, setAssignmentTargets, plcVideoResultsOn]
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
      const issuedEdit = await issuedClassEdit(classEdit, session.data());
      const commitEdit = () => {
        const batch = writeBatch(db);
        stageAssignmentClassEdit(batch, {
          assignmentRef,
          sessionRef,
          keepClassIds: externalClassIds(session.data()?.classIds as unknown[]),
          currentSession: session.data(),
          edit: issuedEdit,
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

      let syncGroupId = meta.sync?.groupId;
      let mintedLinkage = false;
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
      let ref;
      try {
        ref = await addDoc(collection(db, SHARED_VA_ASSIGNMENTS_COLLECTION), {
          ...payload,
          ...(await sessionDistrictStamp()),
        });
      } catch (err) {
        if (mintedLinkage) {
          try {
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

  const peekSharedAssignment = useCallback<
    UseVideoActivityAssignmentsResult['peekSharedAssignment']
  >(
    async (shareId) => {
      const shared = await readSharedAssignment(shareId);
      if (!shared?.syncGroupId) return shared;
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

  const importSharedAssignment = useCallback<
    UseVideoActivityAssignmentsResult['importSharedAssignment']
  >(
    async (shareId, options) => {
      if (!userId) throw new Error('Not authenticated');
      const sharedDoc = await readSharedAssignment(shareId);
      if (!sharedDoc) {
        throw new Error('Shared video activity not found.');
      }

      let syncedFromLinkage: VideoActivityAssignmentSyncLinkage | undefined;
      let canonicalContent: {
        title: string;
        youtubeUrl: string;
        questions: typeof sharedDoc.questions;
        playback: ReturnType<typeof syncedPlayback>;
      } | null = null;
      let joinedGroupId: string | undefined;
      if (options.mode === 'sync' && sharedDoc.syncGroupId) {
        try {
          const joinResult = await callJoinSyncedVideoActivityGroup(shareId);
          if (!joinResult.alreadyJoined) joinedGroupId = joinResult.groupId;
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
          if (joinedGroupId) {
            await callLeaveSyncedVideoActivityGroup(joinedGroupId).catch(
              (leaveErr) =>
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

      const importedActivity: VideoActivityData = {
        id: crypto.randomUUID(),
        title: canonicalContent?.title ?? sharedDoc.title,
        youtubeUrl: canonicalContent?.youtubeUrl ?? sharedDoc.youtubeUrl,
        ...(canonicalContent?.playback ?? videoActivityPlayback(sharedDoc)),
        questions: canonicalContent?.questions ?? sharedDoc.questions,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const rollbackLeave = async (rollbackErrCtx: string): Promise<void> => {
        if (!joinedGroupId) return;
        await callLeaveSyncedVideoActivityGroup(joinedGroupId).catch(
          (leaveErr) => logError(rollbackErrCtx, leaveErr, { shareId })
        );
      };

      try {
        const savedMeta = await options.saveActivity(importedActivity);

        if (syncedFromLinkage && options.attachSyncLinkage) {
          await options.attachSyncLinkage(savedMeta.id, {
            groupId: syncedFromLinkage.groupId,
            lastSyncedVersion: syncedFromLinkage.syncedVersion,
          });
        }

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
            ...(syncedFromLinkage
              ? { syncGroupId: syncedFromLinkage.groupId }
              : {}),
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
        gradeRef: ReturnType<typeof doc>;
        grade: VaGradeDoc;
      }
      const updates: ResponseUpdate[] = [];
      for (const d of responseDocs) {
        const data = d.data() as VideoActivityResponse;
        const patch = publishPatch(data, d.id);
        updates.push({
          ref: d.ref,
          patch,
          gradeRef: vaGradeRef(assignmentId, d.id),
          grade: vaGradeDoc(data, patch, visibility, now),
        });
      }

      const MAX_BATCH_WRITES = 400;
      const RESPONSES_PER_BATCH = MAX_BATCH_WRITES / 2;
      const firstBatch = writeBatch(db);
      firstBatch.update(assignmentRef, {
        scoreVisibility: visibility,
        scorePublishedAt: now,
        updatedAt: now,
      });
      const sessionPatch: Record<string, unknown> = {
        scoreVisibility: visibility,
        protection: protection ?? deleteField(),
        revealedAnswers: deleteField(),
      };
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
