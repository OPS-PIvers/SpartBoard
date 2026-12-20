import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { adminAudioBucket, purgeRecording } from './plcRecordingCore';
import { mapWithConcurrency } from './utils/mapWithConcurrency';
import {
  PLC_DETACHED_SUBCOLLECTION,
  PLC_HEADER_COLLECTIONS,
} from './plcSyncJoinGuards';

export const STALE_PRESENCE_MS = 5 * 60 * 1000;

export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export const TOMBSTONE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

export const VERSION_HISTORY_LIMIT = 10;

export const MAX_PLCS_PER_RUN = 5000;

export const PLC_PAGE_SIZE = 200;

export const MAX_GROUPS_PER_RUN = 5000;
export const GROUP_SWEEP_CONCURRENCY = 8;

export const GROUP_PAGE_SIZE = 500;

export const MAX_CATEGORY_SCAN_PER_PLC = 5000;

export const CATEGORY_PAGE_SIZE = 500;

export const MAX_VERSIONS_SCAN_PER_GROUP = 5000;

const BATCH_CHUNK = 250;

export const SOFT_DELETE_SUBCOLLECTIONS = [
  'notes',
  'todos',
  'docs',
  'quizzes',
  'video_activities',
  'assessments',
  'meetings',
  'comments',
  'flashcard_sets',
] as const;

export const SYNCED_GROUP_COLLECTIONS = [
  'synced_quizzes',
  'synced_video_activities',
] as const;

export function toMillis(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    const ms = (value as { toMillis: () => unknown }).toMillis();
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : 0;
  }
  return 0;
}

export function isStalePresence(
  lastActiveAt: unknown,
  now: number,
  thresholdMs: number = STALE_PRESENCE_MS
): boolean {
  return now - toMillis(lastActiveAt) > thresholdMs;
}

export function isExpiredTombstone(
  deletedAt: unknown,
  now: number,
  graceMs: number = TOMBSTONE_GRACE_MS,
  lastWriteMs?: number
): boolean {
  if (deletedAt === null || deletedAt === undefined) return false;
  const ms = toMillis(deletedAt);
  if (ms <= 0) return false;
  const since = Math.max(ms, lastWriteMs ?? 0);
  return now - since > graceMs;
}

export function isStaleActivity(
  createdAt: unknown,
  now: number,
  retentionMs: number = ACTIVITY_RETENTION_MS
): boolean {
  return now - toMillis(createdAt) > retentionMs;
}

export function isEmptyGroup(group: {
  participants?: unknown;
  districtItemId?: unknown;
}): boolean {
  if (typeof group.districtItemId === 'string' && group.districtItemId !== '') {
    return false;
  }
  const participants = group.participants;
  if (
    participants === null ||
    participants === undefined ||
    typeof participants !== 'object'
  ) {
    return true;
  }
  return Object.keys(participants).length === 0;
}

interface CategoryCounts {
  emptyGroups: number;
  activity: number;
  presence: number;
  tombstones: number;
  versionOverflow: number;
  orphanAggregates: number;
  orphanRecordings: number;
  staleHeaderMarkers: number;
}

export type PurgeRecording = (
  ref: admin.firestore.DocumentReference
) => Promise<void>;

const defaultPurgeRecording: PurgeRecording = (ref) =>
  purgeRecording({ db: admin.firestore(), bucket: adminAudioBucket() }, ref);

type Firestore = admin.firestore.Firestore;
type QueryDocSnap = admin.firestore.QueryDocumentSnapshot;

async function deleteRefs(
  db: Firestore,
  refs: admin.firestore.DocumentReference[]
): Promise<number> {
  let deleted = 0;
  for (let i = 0; i < refs.length; i += BATCH_CHUNK) {
    const batch = db.batch();
    const chunk = refs.slice(i, i + BATCH_CHUNK);
    for (const ref of chunk) batch.delete(ref);
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

export const REAPED_SYNC_GROUPS = 'reaped_sync_groups';

async function reapGroups(
  db: Firestore,
  collection: string,
  refs: admin.firestore.DocumentReference[]
): Promise<number> {
  let reaped = 0;
  const tombstones = db.collection(REAPED_SYNC_GROUPS);
  for (let i = 0; i < refs.length; i += BATCH_CHUNK) {
    const batch = db.batch();
    const chunk = refs.slice(i, i + BATCH_CHUNK);
    for (const ref of chunk) {
      batch.set(tombstones.doc(ref.id), { collection, reapedAt: Date.now() });
      batch.delete(ref);
    }
    await batch.commit();
    reaped += chunk.length;
  }
  return reaped;
}

const HEADER_MARKER_PREFIX = 'hdr:';
const HEADER_COLLECTIONS: readonly string[] = [
  ...PLC_HEADER_COLLECTIONS.quiz,
  ...PLC_HEADER_COLLECTIONS['video-activity'],
];

interface MarkerPrune {
  live: number;
  removed: number;
  remaining: admin.firestore.DocumentReference[];
}

async function pruneHeaderMarkers(
  db: Firestore,
  groupRef: admin.firestore.DocumentReference
): Promise<MarkerPrune> {
  try {
    const snap = await groupRef
      .collection(PLC_DETACHED_SUBCOLLECTION)
      .orderBy(admin.firestore.FieldPath.documentId())
      .startAt(HEADER_MARKER_PREFIX)
      .endAt(`${HEADER_MARKER_PREFIX}\uf8ff`)
      .get();
    const stale: admin.firestore.DocumentReference[] = [];
    const remaining: admin.firestore.DocumentReference[] = [];
    let live = 0;
    for (const marker of snap.docs) {
      const m = marker.data();
      const plcId: unknown = m.plcId;
      const coll: unknown = m.headerCollection;
      const headerId: unknown = m.plcContentId;
      if (
        typeof plcId !== 'string' ||
        typeof headerId !== 'string' ||
        typeof coll !== 'string' ||
        !HEADER_COLLECTIONS.includes(coll)
      ) {
        stale.push(marker.ref);
        continue;
      }
      const header = await db
        .collection('plcs')
        .doc(plcId)
        .collection(coll)
        .doc(headerId)
        .get();
      if (!header.exists) {
        stale.push(marker.ref);
        continue;
      }
      remaining.push(marker.ref);
      if (!header.data()?.deletedAt) live += 1;
    }
    const removed = await deleteRefs(db, stale);
    return { live, removed, remaining };
  } catch (err) {
    console.error(
      `[gcPlcOrphans] header marker sweep failed for ${groupRef.path}: ${String(err)}`
    );
    return { live: 1, removed: 0, remaining: [] };
  }
}

async function sweepEmptyGroups(
  db: Firestore,
  counts: CategoryCounts,
  prunedGroups: Set<string>
): Promise<number> {
  let total = 0;
  for (const collection of SYNCED_GROUP_COLLECTIONS) {
    let lastDoc: QueryDocSnap | undefined;
    let visited = 0;
    while (visited < MAX_GROUPS_PER_RUN) {
      let pageQuery = db
        .collection(collection)
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(GROUP_PAGE_SIZE);
      if (lastDoc) pageQuery = pageQuery.startAfter(lastDoc);
      const page = await pageQuery.get();
      if (page.size === 0) break;

      const reapable: admin.firestore.DocumentReference[] = [];
      const reapableMarkers: admin.firestore.DocumentReference[] = [];
      for (const doc of page.docs) {
        visited += 1;
        if (!isEmptyGroup(doc.data())) continue;
        const markers = await pruneHeaderMarkers(db, doc.ref);
        prunedGroups.add(doc.ref.path);
        counts.staleHeaderMarkers += markers.removed;
        if (markers.live === 0) {
          reapable.push(doc.ref);
          reapableMarkers.push(...markers.remaining);
        }
      }
      if (reapable.length > 0) {
        await deleteRefs(db, reapableMarkers);
        total += await reapGroups(db, collection, reapable);
      }

      lastDoc = page.docs[page.docs.length - 1];
      if (page.size < GROUP_PAGE_SIZE) break;
    }
    if (visited >= MAX_GROUPS_PER_RUN) {
      console.warn(
        `[gcPlcOrphans] hit MAX_GROUPS_PER_RUN ceiling (${MAX_GROUPS_PER_RUN}) on ${collection} — raise it or shard the sweep`
      );
    }
  }
  return total;
}

async function sweepVersionOverflow(
  db: Firestore,
  groupRef: admin.firestore.DocumentReference
): Promise<number> {
  const overflowSnap = await groupRef
    .collection('versions')
    .orderBy('version', 'desc')
    .offset(VERSION_HISTORY_LIMIT)
    .limit(MAX_VERSIONS_SCAN_PER_GROUP)
    .get();
  if (overflowSnap.size === 0) return 0;
  if (overflowSnap.size >= MAX_VERSIONS_SCAN_PER_GROUP) {
    console.warn(
      `[gcPlcOrphans] hit MAX_VERSIONS_SCAN_PER_GROUP ceiling (${MAX_VERSIONS_SCAN_PER_GROUP}) on ${groupRef.path}/versions — raise it or shard the sweep`
    );
  }
  return deleteRefs(
    db,
    overflowSnap.docs.map((d) => d.ref)
  );
}

async function fetchCategoryPaginated(
  collectionRef: admin.firestore.CollectionReference
): Promise<QueryDocSnap[]> {
  const results: QueryDocSnap[] = [];
  let lastDoc: QueryDocSnap | undefined;
  while (results.length < MAX_CATEGORY_SCAN_PER_PLC) {
    const pageLimit = Math.min(
      CATEGORY_PAGE_SIZE,
      MAX_CATEGORY_SCAN_PER_PLC - results.length
    );
    let query = collectionRef
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(pageLimit);
    if (lastDoc) query = query.startAfter(lastDoc);
    const page = await query.get();
    if (page.size === 0) break;
    results.push(...page.docs);
    lastDoc = page.docs[page.docs.length - 1];
    if (page.size < pageLimit) break;
  }
  if (results.length >= MAX_CATEGORY_SCAN_PER_PLC) {
    console.warn(
      `[gcPlcOrphans] hit MAX_CATEGORY_SCAN_PER_PLC ceiling (${MAX_CATEGORY_SCAN_PER_PLC}) on ${collectionRef.path} — raise it or shard the sweep`
    );
  }
  return results;
}

async function sweepPlc(
  db: Firestore,
  plcRef: admin.firestore.DocumentReference,
  now: number,
  purge: PurgeRecording
): Promise<
  Omit<CategoryCounts, 'emptyGroups' | 'versionOverflow' | 'staleHeaderMarkers'>
> {
  const activityDocs = await fetchCategoryPaginated(
    plcRef.collection('activity')
  );
  const staleActivity = activityDocs
    .filter((d: QueryDocSnap) => isStaleActivity(d.data().createdAt, now))
    .map((d: QueryDocSnap) => d.ref);

  const presenceDocs = await fetchCategoryPaginated(
    plcRef.collection('presence')
  );
  const stalePresence = presenceDocs
    .filter((d: QueryDocSnap) => isStalePresence(d.data().lastActiveAt, now))
    .map((d: QueryDocSnap) => d.ref);

  const expiredTombstones: admin.firestore.DocumentReference[] = [];
  const liveAssessmentIds = new Set<string>();
  let liveNoteIds: Set<string> | null = null;
  for (const sub of SOFT_DELETE_SUBCOLLECTIONS) {
    const subDocs = await fetchCategoryPaginated(plcRef.collection(sub));
    if (sub === 'notes' && subDocs.length < MAX_CATEGORY_SCAN_PER_PLC) {
      liveNoteIds = new Set();
    }
    for (const d of subDocs) {
      if (
        isExpiredTombstone(
          d.data().deletedAt,
          now,
          TOMBSTONE_GRACE_MS,
          d.updateTime.toMillis()
        )
      ) {
        expiredTombstones.push(d.ref);
      } else if (sub === 'assessments' && d.data().deletedAt == null) {
        liveAssessmentIds.add(d.id);
      } else if (sub === 'notes') {
        liveNoteIds?.add(d.id);
      }
    }
  }

  const aggregateDocs = await fetchCategoryPaginated(
    plcRef.collection('aggregates')
  );
  const orphanAggregates = aggregateDocs
    .filter((d: QueryDocSnap) => !liveAssessmentIds.has(d.id))
    .map((d: QueryDocSnap) => d.ref);

  const [activity, presence, tombstones, aggregates] = await Promise.all([
    deleteRefs(db, staleActivity),
    deleteRefs(db, stalePresence),
    deleteRefs(db, expiredTombstones),
    deleteRefs(db, orphanAggregates),
  ]);
  const orphanRecordings = liveNoteIds
    ? await sweepOrphanRecordings(plcRef, liveNoteIds, purge)
    : 0;
  return {
    activity,
    presence,
    tombstones,
    orphanAggregates: aggregates,
    orphanRecordings,
  };
}

async function sweepOrphanRecordings(
  plcRef: admin.firestore.DocumentReference,
  liveNoteIds: Set<string>,
  purge: PurgeRecording
): Promise<number> {
  const recordings = await fetchCategoryPaginated(
    plcRef.collection('recordings')
  );
  let purged = 0;
  for (const rec of recordings) {
    const noteId: unknown = rec.data().noteId;
    if (typeof noteId !== 'string' || noteId === '') continue;
    if (liveNoteIds.has(noteId)) continue;
    const note = await plcRef.collection('notes').doc(noteId).get();
    if (note.exists) continue;
    try {
      await purge(rec.ref);
      purged += 1;
    } catch (err) {
      console.error(
        `[gcPlcOrphans] failed to purge recording ${rec.ref.path}: ${String(err)}`
      );
    }
  }
  return purged;
}

export async function runGcPlcOrphans(
  db: Firestore,
  now: number = Date.now(),
  purge: PurgeRecording = defaultPurgeRecording
): Promise<CategoryCounts> {
  const counts: CategoryCounts = {
    emptyGroups: 0,
    activity: 0,
    presence: 0,
    tombstones: 0,
    versionOverflow: 0,
    orphanAggregates: 0,
    orphanRecordings: 0,
    staleHeaderMarkers: 0,
  };

  const prunedGroups = new Set<string>();
  counts.emptyGroups = await sweepEmptyGroups(db, counts, prunedGroups);
  for (const collection of SYNCED_GROUP_COLLECTIONS) {
    let lastGroupDoc: QueryDocSnap | undefined;
    let groupsVisited = 0;
    while (groupsVisited < MAX_GROUPS_PER_RUN) {
      let pageQuery = db
        .collection(collection)
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(GROUP_PAGE_SIZE);
      if (lastGroupDoc) pageQuery = pageQuery.startAfter(lastGroupDoc);
      const page = await pageQuery.get();
      if (page.size === 0) break;

      groupsVisited += page.size;
      await mapWithConcurrency(
        page.docs,
        GROUP_SWEEP_CONCURRENCY,
        async (doc) => {
          const trimmed = await sweepVersionOverflow(db, doc.ref);
          counts.versionOverflow += trimmed;
          if (!prunedGroups.has(doc.ref.path)) {
            const { removed } = await pruneHeaderMarkers(db, doc.ref);
            counts.staleHeaderMarkers += removed;
          }
        }
      );

      lastGroupDoc = page.docs[page.docs.length - 1];
      if (page.size < GROUP_PAGE_SIZE) break;
    }
    if (groupsVisited >= MAX_GROUPS_PER_RUN) {
      console.warn(
        `[gcPlcOrphans] hit MAX_GROUPS_PER_RUN ceiling (${MAX_GROUPS_PER_RUN}) on ${collection} — raise it or shard the sweep`
      );
    }
  }

  let lastPlcDoc: QueryDocSnap | undefined;
  let plcsVisited = 0;
  while (plcsVisited < MAX_PLCS_PER_RUN) {
    let pageQuery = db
      .collection('plcs')
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(PLC_PAGE_SIZE);
    if (lastPlcDoc) pageQuery = pageQuery.startAfter(lastPlcDoc);
    const page = await pageQuery.get();
    if (page.size === 0) break;

    for (const plcDoc of page.docs) {
      plcsVisited += 1;
      const perPlc = await sweepPlc(db, plcDoc.ref, now, purge);
      counts.activity += perPlc.activity;
      counts.presence += perPlc.presence;
      counts.tombstones += perPlc.tombstones;
      counts.orphanAggregates += perPlc.orphanAggregates;
      counts.orphanRecordings += perPlc.orphanRecordings;
    }

    lastPlcDoc = page.docs[page.docs.length - 1];
    if (page.size < PLC_PAGE_SIZE) break;
  }

  if (plcsVisited >= MAX_PLCS_PER_RUN) {
    console.warn(
      `[gcPlcOrphans] hit MAX_PLCS_PER_RUN safety ceiling (${MAX_PLCS_PER_RUN}) — raise it or shard the sweep`
    );
  }

  return counts;
}

export const gcPlcOrphans = onSchedule(
  {
    schedule: '15 3 * * *',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
  },
  async () => {
    const db = admin.firestore();
    const counts = await runGcPlcOrphans(db);
    console.log(
      `[gcPlcOrphans] swept: ${counts.emptyGroups} empty synced groups, ` +
        `${counts.activity} stale activity events, ` +
        `${counts.presence} stale presence docs, ` +
        `${counts.tombstones} expired tombstones, ` +
        `${counts.versionOverflow} overflow version snapshots, ` +
        `${counts.orphanAggregates} orphan aggregates, ` +
        `${counts.orphanRecordings} recordings of deleted notes, ` +
        `${counts.staleHeaderMarkers} stale header detach markers`
    );
  }
);
