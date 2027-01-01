import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { withIssuedClassIds } from '@/utils/sessionClassIds';
import { viewAsSuppressesBackgroundWrites } from '@/utils/viewAsTab';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  ActivityWallAssignment,
  ActivityWallLibraryEntry,
  ActivityWallSession,
  ActivityWallSubmission,
  SharedActivityWall,
} from '@/types';
import {
  effectiveWallClassIds,
  mirrorSessionFromEntry,
  normalizeActivityWallSubmission,
} from '@/utils/activityWallNormalize';
import { isPhotoWall } from '@/utils/activityWallTypes';
import type { WallMovePatch } from '@/components/activityWall/render';
import { activityWallSessionId } from '@/utils/activityWallLinks';
import {
  classWallSession,
  clearingWallModes,
  setWallAssignmentOpen,
  syncSharedWallAssignments,
} from '@/utils/activityWallAssign';
import { isSandboxed } from '@/utils/tourSandbox';
import {
  boardItemPickKey,
  recordBoardItemPicks,
  watchBoardItemPick,
} from '@/utils/boardItemPicks';

const CLEAR_CHUNK_SIZE = 400;

export const LEGACY_WALL_PICKS_CUTOFF_MS = Date.UTC(2027, 0, 31);

const legacyWallPicks = new Set<string>();

export const writeSessionMirror = async (
  uid: string,
  entry: ActivityWallLibraryEntry,
  overrides: Partial<ActivityWallSession> = {}
): Promise<void> => {
  if (isSandboxed(entry.id)) return;
  const sessionId = activityWallSessionId(uid, entry.id);
  const payload: Record<string, unknown> = {
    ...(await withIssuedClassIds({
      ...clearingWallModes(mirrorSessionFromEntry(entry, uid)),
      ...(effectiveWallClassIds(entry).length === 0
        ? { memberClassIds: {} }
        : {}),
      ...overrides,
    })),
    ...(await sessionDistrictStamp()),
    updatedAt: Date.now(),
  };
  await setDoc(doc(db, 'activity_wall_sessions', sessionId), payload, {
    merge: true,
  });
};

export const wallBoardAccessDoc = (sessionId: string) =>
  doc(db, 'activity_wall_sessions', sessionId, 'boardAccess', 'boards');

export const nextWallBoardShareIds = async (
  known: string[],
  boardShareEntry: string
): Promise<string[] | null> => {
  if (known.includes(boardShareEntry)) return null;
  const shareId = boardShareEntry.split('/')[0];
  let kept = known.filter(
    (id) => id.includes('/') && id.split('/')[0] !== shareId
  );
  if (kept.length >= 3) {
    const pinned = kept;
    const alive = await Promise.all(
      pinned.map((id) =>
        getDoc(doc(db, 'shared_boards', id.split('/')[0]))
          .then((snap) => snap.exists())
          .catch(() => true)
      )
    );
    kept = pinned.filter((_, index) => alive[index]);
    if (kept.length >= 3) return null;
  }
  return [boardShareEntry, ...kept];
};

export interface DriveSyncCounts {
  failed: number;
  lost: number;
  needsConsent: number;
}

export interface UseActivityWallSessionResult {
  sessionId: string | null;
  session: ActivityWallSession | null;
  submissions: ActivityWallSubmission[];
  pendingCount: number;
  driveSync: DriveSyncCounts;
  latestShareCode: string | undefined;
  latestShareId: string | undefined;
  approve: (submissionId: string) => Promise<void>;
  reject: (submissionId: string) => Promise<void>;
  deletePost: (submissionId: string) => Promise<void>;
  movePost: (submissionId: string, patch: WallMovePatch) => Promise<void>;
  pinPost: (submissionId: string, pinned: boolean) => Promise<void>;
  editPost: (
    submissionId: string,
    changes: { content?: string; title?: string }
  ) => Promise<void>;
  setAcceptingResponses: (accepting: boolean) => Promise<void>;
  setStudentsCanSeePosts: (visible: boolean) => Promise<void>;
  setTimelineDatesHidden: (hidden: boolean) => Promise<void>;
}

const submissionsCollection = (sessionId: string) =>
  collection(db, 'activity_wall_sessions', sessionId, 'submissions');

const submissionDoc = (sessionId: string, submissionId: string) =>
  doc(db, 'activity_wall_sessions', sessionId, 'submissions', submissionId);

export const clearWallSubmissions = async (
  sessionId: string
): Promise<void> => {
  const snap = await getDocs(submissionsCollection(sessionId));
  for (let i = 0; i < snap.docs.length; i += CLEAR_CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const docSnap of snap.docs.slice(i, i + CLEAR_CHUNK_SIZE)) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
  }
};

export type WallPostActions = Pick<
  UseActivityWallSessionResult,
  'approve' | 'reject' | 'deletePost' | 'movePost' | 'pinPost' | 'editPost'
>;

export const useWallPostActions = (
  sessionId: string | null
): WallPostActions => {
  const writeSubmission = useCallback(
    async (submissionId: string, patch: Record<string, unknown>) => {
      if (!sessionId) return;
      await updateDoc(submissionDoc(sessionId, submissionId), patch);
    },
    [sessionId]
  );

  const approve = useCallback(
    (submissionId: string) =>
      writeSubmission(submissionId, { status: 'approved' }),
    [writeSubmission]
  );

  const reject = useCallback(
    async (submissionId: string) => {
      if (!sessionId) return;
      await deleteDoc(submissionDoc(sessionId, submissionId));
    },
    [sessionId]
  );

  const deletePost = reject;

  const movePost = useCallback(
    (submissionId: string, patch: WallMovePatch) => {
      const write: Record<string, unknown> = {};
      if ('sectionId' in patch) {
        write.sectionId =
          patch.sectionId === null ? deleteField() : patch.sectionId;
      }
      if ('cellKey' in patch) {
        write.cellKey = patch.cellKey === null ? deleteField() : patch.cellKey;
      }
      if (typeof patch.order === 'number') write.order = patch.order;
      if (Object.keys(write).length === 0) return Promise.resolve();
      return writeSubmission(submissionId, write);
    },
    [writeSubmission]
  );

  const pinPost = useCallback(
    (submissionId: string, pinned: boolean) =>
      writeSubmission(submissionId, { pinned }),
    [writeSubmission]
  );

  const editPost = useCallback(
    (submissionId: string, changes: { content?: string; title?: string }) => {
      const write: Record<string, unknown> = { editedAt: Date.now() };
      if (typeof changes.content === 'string') write.content = changes.content;
      if (typeof changes.title === 'string') write.title = changes.title;
      return writeSubmission(submissionId, write);
    },
    [writeSubmission]
  );

  return useMemo(
    () => ({ approve, reject, deletePost, movePost, pinPost, editPost }),
    [approve, reject, deletePost, movePost, pinPost, editPost]
  );
};

export const useActivityWallSession = (
  uid: string | undefined,
  entry: ActivityWallLibraryEntry | null,
  saveActivity: (entry: ActivityWallLibraryEntry) => Promise<void>,
  boardShareEntry?: string | null,
  assigned?: {
    classWall: ActivityWallAssignment | null;
    assignments: readonly ActivityWallAssignment[];
  }
): UseActivityWallSessionResult => {
  const classWall =
    assigned?.classWall && entry && assigned.classWall.activityId === entry.id
      ? assigned.classWall
      : null;
  const sessionId =
    uid && entry
      ? classWall
        ? classWall.sessionId
        : activityWallSessionId(uid, entry.id)
      : null;

  const session = useMemo<ActivityWallSession | null>(
    () =>
      uid && entry
        ? classWall
          ? classWallSession(entry, uid, classWall)
          : mirrorSessionFromEntry(entry, uid, { timelineDates: true })
        : null,
    [entry, uid, classWall]
  );

  const [state, setState] = useState<{
    sessionId: string | null;
    submissions: ActivityWallSubmission[];
  }>({ sessionId: null, submissions: [] });

  const mirrorKey = session
    ? JSON.stringify({ ...session, updatedAt: 0 })
    : null;
  const sandboxed = !!entry && isSandboxed(entry.id);
  useEffect(() => {
    if (!sessionId || !mirrorKey || sandboxed) return;
    const payload = {
      ...(JSON.parse(mirrorKey) as Record<string, unknown>),
      updatedAt: Date.now(),
    };
    void Promise.all([withIssuedClassIds(payload), sessionDistrictStamp()])
      .then(([issued, district]) =>
        setDoc(
          doc(db, 'activity_wall_sessions', sessionId),
          { ...clearingWallModes(issued), ...district },
          { merge: true }
        )
      )
      .catch((err) => {
        console.error('[ActivityWall] Failed to mirror session doc:', err);
      });
  }, [sessionId, mirrorKey, sandboxed]);

  const [shareInfo, setShareInfo] = useState<{
    sessionId: string | null;
    latestShareCode: string | undefined;
    latestShareId: string | undefined;
    boardAccessAt?: number;
  }>({ sessionId: null, latestShareCode: undefined, latestShareId: undefined });

  useEffect(() => {
    if (!sessionId) return;
    const unsubscribe = onSnapshot(
      doc(db, 'activity_wall_sessions', sessionId),
      (snap) => {
        const data = snap.data() as ActivityWallSession | undefined;
        setShareInfo({
          sessionId,
          latestShareCode: data?.latestShareCode,
          latestShareId: data?.latestShareId,
          boardAccessAt: data?.boardAccessAt,
        });
      },
      (err) => {
        console.error('[ActivityWall] Session share listener failed:', err);
      }
    );
    return unsubscribe;
  }, [sessionId]);

  const latestShareCode =
    shareInfo.sessionId === sessionId ? shareInfo.latestShareCode : undefined;
  const latestShareId =
    shareInfo.sessionId === sessionId ? shareInfo.latestShareId : undefined;

  const accessSessionId = boardShareEntry && !sandboxed ? sessionId : null;
  const [boardAccess, setBoardAccess] = useState<{
    sessionId: string;
    ids: string[];
  } | null>(null);
  useEffect(() => {
    if (!accessSessionId) return undefined;
    return onSnapshot(
      wallBoardAccessDoc(accessSessionId),
      (snap) => {
        const ids: unknown = snap.data()?.boardShareIds;
        setBoardAccess({
          sessionId: accessSessionId,
          ids: Array.isArray(ids)
            ? ids.filter((id): id is string => typeof id === 'string')
            : [],
        });
      },
      (err) => {
        console.error('[ActivityWall] Board access listener failed:', err);
      }
    );
  }, [accessSessionId]);

  const knownBoardShareIds =
    boardAccess && boardAccess.sessionId === accessSessionId
      ? boardAccess.ids
      : null;
  const missingBoardShareKey =
    accessSessionId &&
    boardShareEntry &&
    knownBoardShareIds &&
    !knownBoardShareIds.includes(boardShareEntry)
      ? JSON.stringify(knownBoardShareIds)
      : null;
  const pickKey = entry ? boardItemPickKey('activityWall', entry.id) : null;
  useEffect(() => {
    if (!uid || !pickKey || !accessSessionId || !boardShareEntry)
      return undefined;
    if (!missingBoardShareKey || viewAsSuppressesBackgroundWrites())
      return undefined;
    const known = JSON.parse(missingBoardShareKey) as string[];
    let opening = false;
    return watchBoardItemPick(
      uid,
      boardShareEntry.split('/')[0],
      pickKey,
      () => {
        if (opening) return;
        opening = true;
        void nextWallBoardShareIds(known, boardShareEntry)
          .then(async (next) => {
            if (!next) return;
            await setDoc(
              wallBoardAccessDoc(accessSessionId),
              { boardShareIds: next },
              { merge: true }
            );
            await updateDoc(
              doc(db, 'activity_wall_sessions', accessSessionId),
              { boardAccessAt: Date.now() }
            );
          })
          .catch((err) => {
            console.error('[ActivityWall] Failed to open wall to board:', err);
          });
      }
    );
  }, [uid, pickKey, accessSessionId, boardShareEntry, missingBoardShareKey]);

  const legacyAccessAt =
    shareInfo.sessionId === accessSessionId
      ? shareInfo.boardAccessAt
      : undefined;
  const legacyPickKey =
    uid &&
    pickKey &&
    boardShareEntry &&
    knownBoardShareIds?.includes(boardShareEntry) &&
    typeof legacyAccessAt === 'number' &&
    legacyAccessAt < LEGACY_WALL_PICKS_CUTOFF_MS
      ? `${uid}/${boardShareEntry.split('/')[0]}/${pickKey}`
      : null;
  useEffect(() => {
    if (!legacyPickKey || legacyWallPicks.has(legacyPickKey)) return;
    if (viewAsSuppressesBackgroundWrites()) return;
    legacyWallPicks.add(legacyPickKey);
    const [owner, shareId, key] = legacyPickKey.split('/');
    void recordBoardItemPicks(owner, shareId, [key]);
  }, [legacyPickKey]);

  const seededEntryIdRef = useRef<string | null>(null);
  const needsEngagementSeed =
    !!entry &&
    !!latestShareId &&
    entry.allowLikes === undefined &&
    entry.allowComments === undefined &&
    entry.allowCommentResponses === undefined;
  useEffect(() => {
    if (!needsEngagementSeed || !entry || !latestShareId) return undefined;
    if (seededEntryIdRef.current === entry.id) return undefined;
    seededEntryIdRef.current = entry.id;
    let cancelled = false;
    void getDoc(doc(db, 'shared_activity_walls', latestShareId))
      .then(async (snap) => {
        const share = snap.data() as Partial<SharedActivityWall> | undefined;
        if (cancelled || !share) return;
        await saveActivity({
          ...entry,
          allowLikes: share.allowLikes === true,
          allowComments: share.allowComments === true,
          allowCommentResponses: share.allowCommentResponses === true,
          updatedAt: Date.now(),
        });
      })
      .catch((err) => {
        console.error('[ActivityWall] Engagement seed failed:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [needsEngagementSeed, entry, latestShareId, saveActivity]);

  const photoWall = !!entry && isPhotoWall(entry);
  useEffect(() => {
    if (!sessionId) return;
    const unsubscribe = onSnapshot(
      submissionsCollection(sessionId),
      (snap) => {
        setState({
          sessionId,
          submissions: snap.docs.map((docSnap) =>
            normalizeActivityWallSubmission(
              docSnap.id,
              docSnap.data(),
              photoWall
            )
          ),
        });
      },
      (err) => {
        console.error('[ActivityWall] Submissions listener failed:', err);
      }
    );
    return unsubscribe;
  }, [sessionId, photoWall]);

  const submissions = useMemo(
    () => (state.sessionId === sessionId ? state.submissions : []),
    [sessionId, state]
  );

  const pendingCount = useMemo(
    () => submissions.filter((s) => s.status === 'pending').length,
    [submissions]
  );

  const driveSync = useMemo<DriveSyncCounts>(() => {
    let failed = 0;
    let lost = 0;
    let needsConsent = 0;
    for (const submission of submissions) {
      if (submission.archiveStatus === 'failed') failed += 1;
      if (submission.archiveStatus === 'lost') lost += 1;
      if (submission.archiveError === 'needs-consent') needsConsent += 1;
    }
    return { failed, lost, needsConsent };
  }, [submissions]);

  const { approve, reject, deletePost, movePost, pinPost, editPost } =
    useWallPostActions(sessionId);

  const assignments = assigned?.assignments;
  const setAcceptingResponses = useCallback(
    async (accepting: boolean) => {
      if (!entry || !uid) return;
      if (classWall) {
        await setWallAssignmentOpen(uid, classWall, accepting);
        return;
      }
      const next = {
        ...entry,
        acceptingResponses: accepting,
        updatedAt: Date.now(),
      };
      await saveActivity(next);
      await writeSessionMirror(uid, next);
      if (assignments)
        await syncSharedWallAssignments(uid, entry.id, accepting, assignments);
    },
    [entry, saveActivity, uid, classWall, assignments]
  );

  const setStudentsCanSeePosts = useCallback(
    async (visible: boolean) => {
      if (!entry || !uid) return;
      const next = {
        ...entry,
        studentsCanSeePosts: visible,
        updatedAt: Date.now(),
      };
      await saveActivity(next);
      await writeSessionMirror(uid, next);
    },
    [entry, saveActivity, uid]
  );

  const setTimelineDatesHidden = useCallback(
    async (hidden: boolean) => {
      if (!entry || !uid) return;
      const next = {
        ...entry,
        timelineDatesHidden: hidden,
        updatedAt: Date.now(),
      };
      await saveActivity(next);
      await writeSessionMirror(uid, next);
    },
    [entry, saveActivity, uid]
  );

  return {
    sessionId,
    session,
    submissions,
    pendingCount,
    driveSync,
    latestShareCode,
    latestShareId,
    approve,
    reject,
    deletePost,
    movePost,
    pinPost,
    editPost,
    setAcceptingResponses,
    setStudentsCanSeePosts,
    setTimelineDatesHidden,
  };
};
