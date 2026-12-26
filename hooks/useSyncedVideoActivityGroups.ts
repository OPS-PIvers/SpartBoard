import { useSyncedGroupsByIds } from '@/hooks/useSyncedGroupsByIds';
import {
  VERSIONS_SUBCOLLECTION,
  listSyncedGroupVersions,
  writeSyncedGroupVersion,
} from '@/utils/syncedGroupVersions';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import {
  deleteField,
  doc,
  getDoc,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { SyncedGroupNotParticipantError } from '@/hooks/useSyncedQuizGroups';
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

export const useSyncedVideoActivityGroupsByIds = (
  syncGroupIds: readonly string[] | undefined
) =>
  useSyncedGroupsByIds<SyncedVideoActivityGroup>(
    SYNCED_COLLECTION,
    syncGroupIds,
    'useSyncedVideoActivityGroups'
  );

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

  void writeSyncedGroupVersion(
    SYNCED_COLLECTION,
    'useSyncedVideoActivityGroups',
    groupId,
    {
      version: result.preEditVersion,
      content: result.preEditContent,
      savedBy: input.uid,
      savedAt: Date.now(),
    }
  );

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

export const listSyncedVideoActivityVersions = (groupId: string) =>
  listSyncedGroupVersions<SyncedVideoActivityVersionSnapshot>(
    SYNCED_COLLECTION,
    groupId
  );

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
