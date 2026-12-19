import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  SyncedGroupNotParticipantError,
  VERSION_HISTORY_LIMIT,
} from '@/hooks/useSyncedQuizGroups';
import type {
  PlcVideoActivityVersionContent,
  SyncedVideoActivityGroup,
  SyncedVideoActivityVersionSnapshot,
  VideoActivityBehaviorSettings,
  VideoActivityClip,
  VideoActivityNote,
  VideoActivityQuestion,
} from '@/types';
import { syncedPlaybackFields } from '@/utils/videoActivityClip';

const SYNCED_COLLECTION = 'synced_video_activities';
const VERSIONS_SUBCOLLECTION = 'versions';

export { VERSION_HISTORY_LIMIT };

export interface PublishSyncedVideoActivityInput {
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  expectedVersion: number;
  uid: string;
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  keepPlayback?: boolean;
}

export interface PublishSyncedVideoActivityResult {
  version: number;
}

export class SyncedVideoActivityVersionConflictError extends Error {
  readonly currentVersion: number;
  readonly expectedVersion: number;
  constructor(expectedVersion: number, currentVersion: number) {
    super(
      `Synced video activity canonical version is ${currentVersion} but caller expected ${expectedVersion}.`
    );
    this.name = 'SyncedVideoActivityVersionConflictError';
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

export function useSyncedVideoActivityGroupsByIds(
  syncGroupIds: readonly string[] | undefined
): {
  groups: Map<string, SyncedVideoActivityGroup>;
  loading: boolean;
} {
  const [groups, setGroups] = useState<Map<string, SyncedVideoActivityGroup>>(
    () => new Map()
  );
  const [loading, setLoading] = useState<boolean>(
    () => (syncGroupIds?.length ?? 0) > 0
  );

  const idsKey = Array.from(new Set(syncGroupIds ?? []))
    .sort()
    .join(',');

  const [prevIdsKey, setPrevIdsKey] = useState(idsKey);
  if (prevIdsKey !== idsKey) {
    setPrevIdsKey(idsKey);
    if (idsKey === '') {
      setGroups((prev) => (prev.size === 0 ? prev : new Map()));
      setLoading(false);
    } else {
      const liveIds = new Set(idsKey.split(','));
      setGroups((prev) => {
        let mutated = false;
        const next = new Map<string, SyncedVideoActivityGroup>();
        for (const [groupId, group] of prev) {
          if (liveIds.has(groupId)) {
            next.set(groupId, group);
          } else {
            mutated = true;
          }
        }
        if (!mutated && next.size === prev.size) return prev;
        return next;
      });
      setLoading(true);
    }
  }

  useEffect(() => {
    if (idsKey === '') return;
    const ids = idsKey.split(',');
    const resolved = new Set<string>();
    const total = ids.length;
    const markResolved = (groupId: string) => {
      if (resolved.has(groupId)) return;
      resolved.add(groupId);
      if (resolved.size === total) setLoading(false);
    };
    const unsubs: Array<() => void> = ids.map((groupId) =>
      onSnapshot(
        doc(db, SYNCED_COLLECTION, groupId),
        (snap) => {
          setGroups((prev) => {
            const next = new Map(prev);
            if (snap.exists()) {
              next.set(groupId, {
                id: groupId,
                ...(snap.data() as Omit<SyncedVideoActivityGroup, 'id'>),
              });
            } else {
              next.delete(groupId);
            }
            return next;
          });
          markResolved(groupId);
        },
        (err) => {
          logError('useSyncedVideoActivityGroups.subscribe', err, { groupId });
          markResolved(groupId);
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [idsKey]);

  return { groups, loading };
}

export async function pullSyncedVideoActivityContent(groupId: string): Promise<{
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
  version: number;
}> {
  const snap = await getDoc(doc(db, SYNCED_COLLECTION, groupId));
  if (!snap.exists()) {
    throw new Error('Synced video activity group not found.');
  }
  const data = snap.data() as Pick<
    SyncedVideoActivityGroup,
    | 'title'
    | 'youtubeUrl'
    | 'questions'
    | 'behavior'
    | 'clip'
    | 'notes'
    | 'version'
  >;
  return {
    title: data.title,
    youtubeUrl: data.youtubeUrl ?? '',
    questions: data.questions ?? [],
    behavior: data.behavior,
    ...(data.clip ? { clip: data.clip } : {}),
    ...(Array.isArray(data.notes) ? { notes: data.notes } : {}),
    version: data.version ?? 1,
  };
}

export async function isSyncedVideoActivityGroupParticipant(
  groupId: string,
  uid: string
): Promise<boolean> {
  const snap = await getDoc(doc(db, SYNCED_COLLECTION, groupId)).catch(
    (err: unknown) => {
      if ((err as { code?: string }).code === 'permission-denied') return null;
      throw err;
    }
  );
  const participants = snap?.exists()
    ? (snap.data() as SyncedVideoActivityGroup).participants
    : undefined;
  return (
    !!participants && Object.prototype.hasOwnProperty.call(participants, uid)
  );
}

export async function createSyncedVideoActivityGroup(input: {
  groupId: string;
  uid: string;
  title: string;
  youtubeUrl: string;
  questions: VideoActivityQuestion[];
  plcId?: string;
  behavior?: VideoActivityBehaviorSettings;
  clip?: VideoActivityClip;
  notes?: VideoActivityNote[];
}): Promise<void> {
  const now = Date.now();
  const payload: SyncedVideoActivityGroup = {
    id: input.groupId,
    version: 1,
    title: input.title,
    youtubeUrl: input.youtubeUrl,
    questions: input.questions,
    participants: { [input.uid]: { joinedAt: now } },
    ...(input.plcId ? { plcId: input.plcId } : {}),
    ...(input.behavior ? { behavior: input.behavior } : {}),
    ...syncedPlaybackFields(input),
    createdAt: now,
    updatedAt: now,
    updatedBy: input.uid,
  };
  await setDoc(doc(db, SYNCED_COLLECTION, input.groupId), {
    ...payload,
    ...(await sessionDistrictStamp()),
  });
}

export async function publishSyncedVideoActivity(
  groupId: string,
  input: PublishSyncedVideoActivityInput
): Promise<PublishSyncedVideoActivityResult> {
  const ref = doc(db, SYNCED_COLLECTION, groupId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error('Synced video activity group not found.');
    }
    const current = snap.data() as SyncedVideoActivityGroup;
    if (
      !current.participants ||
      !Object.prototype.hasOwnProperty.call(current.participants, input.uid)
    ) {
      throw new SyncedGroupNotParticipantError();
    }
    if (current.version !== input.expectedVersion) {
      throw new SyncedVideoActivityVersionConflictError(
        input.expectedVersion,
        current.version
      );
    }
    const nextVersion = current.version + 1;
    const now = Date.now();
    const playback = syncedPlaybackFields(input);
    tx.update(ref, {
      version: nextVersion,
      title: input.title,
      youtubeUrl: input.youtubeUrl,
      questions: input.questions,
      updatedAt: now,
      updatedBy: input.uid,
      ...(input.behavior ? { behavior: input.behavior } : {}),
      ...(input.keepPlayback
        ? {}
        : { clip: playback.clip ?? deleteField(), notes: playback.notes }),
    });
    return {
      version: nextVersion,
      preEditContent: buildVideoActivityVersionContent(current),
      preEditVersion: current.version,
    };
  });

  void writeVideoActivityVersionSnapshot(groupId, {
    version: result.preEditVersion,
    content: result.preEditContent,
    savedBy: input.uid,
    savedAt: Date.now(),
  });

  return { version: result.version };
}

export function buildVideoActivityVersionContent(
  source: Pick<
    SyncedVideoActivityGroup,
    'title' | 'youtubeUrl' | 'questions' | 'behavior' | 'clip' | 'notes'
  >
): PlcVideoActivityVersionContent {
  return {
    title: source.title,
    youtubeUrl: source.youtubeUrl ?? '',
    questions: source.questions ?? [],
    ...(source.behavior ? { behavior: source.behavior } : {}),
    ...(Array.isArray(source.notes)
      ? {
          ...(source.clip ? { clip: source.clip } : {}),
          notes: source.notes,
        }
      : {}),
  };
}

async function writeVideoActivityVersionSnapshot(
  groupId: string,
  snapshot: SyncedVideoActivityVersionSnapshot
): Promise<void> {
  try {
    await setDoc(
      doc(
        db,
        SYNCED_COLLECTION,
        groupId,
        VERSIONS_SUBCOLLECTION,
        String(snapshot.version)
      ),
      snapshot
    );
    await pruneVideoActivityVersions(groupId);
  } catch (err) {
    logError('useSyncedVideoActivityGroups.writeVersionSnapshot', err, {
      groupId,
    });
  }
}

async function pruneVideoActivityVersions(groupId: string): Promise<void> {
  const versionsRef = collection(
    db,
    SYNCED_COLLECTION,
    groupId,
    VERSIONS_SUBCOLLECTION
  );
  const snap = await getDocs(query(versionsRef, orderBy('version', 'asc')));
  const overflow = snap.docs.length - VERSION_HISTORY_LIMIT;
  if (overflow <= 0) return;
  await Promise.all(snap.docs.slice(0, overflow).map((d) => deleteDoc(d.ref)));
}

export async function listSyncedVideoActivityVersions(
  groupId: string
): Promise<SyncedVideoActivityVersionSnapshot[]> {
  const versionsRef = collection(
    db,
    SYNCED_COLLECTION,
    groupId,
    VERSIONS_SUBCOLLECTION
  );
  const snap = await getDocs(query(versionsRef, orderBy('version', 'desc')));
  return snap.docs.map((d) => d.data() as SyncedVideoActivityVersionSnapshot);
}

export async function restoreSyncedVideoActivityVersion(
  groupId: string,
  version: number,
  uid: string
): Promise<PublishSyncedVideoActivityResult> {
  const versionSnap = await getDoc(
    doc(db, SYNCED_COLLECTION, groupId, VERSIONS_SUBCOLLECTION, String(version))
  );
  if (!versionSnap.exists()) {
    throw new Error('Synced video activity version snapshot not found.');
  }
  const { content } = versionSnap.data() as SyncedVideoActivityVersionSnapshot;
  const groupSnap = await getDoc(doc(db, SYNCED_COLLECTION, groupId));
  if (!groupSnap.exists()) {
    throw new Error('Synced video activity group not found.');
  }
  const current = groupSnap.data() as SyncedVideoActivityGroup;
  return publishSyncedVideoActivity(groupId, {
    title: content.title,
    youtubeUrl: content.youtubeUrl,
    questions: content.questions,
    expectedVersion: current.version,
    uid,
    ...(content.behavior ? { behavior: content.behavior } : {}),
    ...(Array.isArray(content.notes)
      ? {
          ...(content.clip ? { clip: content.clip } : {}),
          notes: content.notes,
        }
      : { keepPlayback: true }),
  });
}

interface JoinResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}
interface LeaveResponse {
  remainingParticipants: number;
}

export async function callJoinSyncedVideoActivityGroup(
  shareId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<{ shareId: string }, JoinResponse>(
    functions,
    'joinSyncedVideoActivityGroup'
  );
  const result = await fn({ shareId });
  return result.data;
}

export async function callLeaveSyncedVideoActivityGroup(
  groupId: string
): Promise<LeaveResponse> {
  const fn = httpsCallable<{ groupId: string }, LeaveResponse>(
    functions,
    'leaveSyncedVideoActivityGroup'
  );
  const result = await fn({ groupId });
  return result.data;
}

export async function callJoinPlcVideoActivitySyncGroup(
  plcId: string,
  plcVideoActivityId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<
    { plcId: string; plcVideoActivityId: string },
    JoinResponse
  >(functions, 'joinPlcVideoActivitySyncGroup');
  const result = await fn({ plcId, plcVideoActivityId });
  return result.data;
}
