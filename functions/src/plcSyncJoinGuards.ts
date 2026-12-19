import { HttpsError } from 'firebase-functions/v2/https';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function assertPlcMember(
  plcData: Record<string, unknown> | undefined,
  uid: string
): void {
  const memberUids = Array.isArray(plcData?.memberUids)
    ? (plcData?.memberUids as unknown[]).filter(
        (u): u is string => typeof u === 'string'
      )
    : [];
  if (!memberUids.includes(uid)) {
    throw new HttpsError(
      'permission-denied',
      'You are not a member of this PLC.'
    );
  }
}

export function assertPlcContentEditor(
  plcData: Record<string, unknown> | undefined,
  uid: string
): void {
  assertPlcMember(plcData, uid);
  const members = plcData?.members;
  const entry = isRecord(members) ? members[uid] : undefined;
  if (isRecord(entry) && entry.role === 'viewer') {
    throw new HttpsError(
      'permission-denied',
      'Viewers cannot edit shared PLC content.'
    );
  }
}

export const PLC_DETACHED_SUBCOLLECTION = 'plcDetached';

export function isDetachMarkerFor(
  marker: Record<string, unknown> | undefined,
  plcId: string,
  plcContentId: string
): boolean {
  return marker?.plcId === plcId && marker?.plcContentId === plcContentId;
}

const hasKey = (obj: unknown, key: unknown): boolean =>
  isRecord(obj) &&
  typeof key === 'string' &&
  key.length > 0 &&
  Object.prototype.hasOwnProperty.call(obj, key);

export interface LinkSnap {
  data(): Record<string, unknown> | undefined;
  createTime?: { toMillis(): number };
}

function createdSinceRoot(plc: LinkSnap, snap: LinkSnap): boolean {
  const rootAt = plc.createTime?.toMillis();
  const at = snap.createTime?.toMillis();
  return rootAt !== undefined && at !== undefined && at >= rootAt;
}

export function isGroupLinkedToPlc(
  plcId: string,
  plc: LinkSnap,
  header: LinkSnap,
  group: LinkSnap
): boolean {
  const plcData = plc.data();
  const headerData = header.data();
  const groupData = group.data();
  const participants = groupData?.participants;
  if (groupData?.plcId === plcId && !createdSinceRoot(plc, group)) return false;
  if (
    hasKey(participants, headerData?.sharedBy) &&
    createdSinceRoot(plc, header)
  ) {
    return true;
  }
  if (groupData?.plcId !== plcId || !createdSinceRoot(plc, group)) {
    return false;
  }
  const members = plcData?.members;
  const memberUids = isRecord(members)
    ? Object.keys(members).filter((m) => {
        const entry = members[m];
        return isRecord(entry) && entry.status !== 'removed';
      })
    : Array.isArray(plcData?.memberUids)
      ? (plcData?.memberUids as unknown[])
      : [];
  return memberUids.some((m) => hasKey(participants, m));
}

export interface SyncSeat {
  joinedAt: number;
  via?: 'plc' | 'share';
  plcId?: string;
}

export const plcJoinSeat = (now: number, plcId: string): SyncSeat => ({
  joinedAt: now,
  via: 'plc',
  plcId,
});

export const shareJoinSeat = (now: number): SyncSeat => ({
  joinedAt: now,
  via: 'share',
});

export const PLC_HEADER_COLLECTIONS = {
  quiz: ['quizzes', 'assignments'],
  'video-activity': ['video_activities'],
} as const;

export type PlcHeaderGroupKind = keyof typeof PLC_HEADER_COLLECTIONS;

export function plcHeaderMarkerId(
  plcId: string,
  headerCollection: string,
  headerId: string
): string {
  return `hdr:${plcId}:${headerCollection}:${headerId}`;
}

export function isHeaderDetachMarkerValid(
  plcId: string,
  headerId: string,
  plc: LinkSnap,
  header: LinkSnap,
  marker: LinkSnap | undefined
): boolean {
  const m = marker?.data();
  const headerData = header.data();
  const sharedBy = headerData?.sharedBy;
  const headerAt = header.createTime?.toMillis();
  return (
    m !== undefined &&
    m.plcId === plcId &&
    m.plcContentId === headerId &&
    typeof sharedBy === 'string' &&
    sharedBy.length > 0 &&
    m.sharedBy === sharedBy &&
    !headerData?.deletedAt &&
    typeof m.detachedAt === 'number' &&
    headerAt !== undefined &&
    m.detachedAt >= headerAt &&
    createdSinceRoot(plc, header)
  );
}

interface TxReader {
  get(ref: unknown): Promise<LinkSnap & { exists: boolean }>;
}

interface GroupRefLike {
  collection(name: string): { doc(id: string): unknown };
}

export async function assertGroupLinkedOrDetached(
  tx: TxReader,
  groupRef: GroupRefLike,
  plcId: string,
  headerCollection: string,
  headerId: string,
  plc: LinkSnap,
  header: LinkSnap,
  group: LinkSnap
): Promise<void> {
  if (isGroupLinkedToPlc(plcId, plc, header, group)) return;
  const groupData = group.data();
  if (groupData?.plcId !== plcId || createdSinceRoot(plc, group)) {
    const markerSnap = await tx.get(
      groupRef
        .collection(PLC_DETACHED_SUBCOLLECTION)
        .doc(plcHeaderMarkerId(plcId, headerCollection, headerId))
    );
    if (
      markerSnap.exists &&
      isHeaderDetachMarkerValid(plcId, headerId, plc, header, markerSnap)
    ) {
      return;
    }
  }
  assertGroupLinkedToPlc(plcId, plc, header, group);
}

export function assertGroupLinkedToPlc(
  plcId: string,
  plc: LinkSnap,
  header: LinkSnap,
  group: LinkSnap
): void {
  if (isGroupLinkedToPlc(plcId, plc, header, group)) return;
  throw new HttpsError(
    'permission-denied',
    'This synced group is not shared with this PLC.'
  );
}

export function assertShareAuthorInGroup(
  share: Record<string, unknown> | undefined,
  group: Record<string, unknown> | undefined
): void {
  if (hasKey(group?.participants, share?.originalAuthor)) return;
  throw new HttpsError(
    'permission-denied',
    'This share is not linked to that synced group.'
  );
}
