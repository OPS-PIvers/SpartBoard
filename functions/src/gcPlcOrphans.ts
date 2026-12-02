/**
 * Nightly PLC garbage-collection sweep (Wave 4 — PRD §5.3 / §3.4 / §3.1 /
 * §3.3, Decisions 5.3, 3.4, 3.1, 2.1).
 *
 * Modeled on `expireSubShares.ts`: an `onSchedule` function that pins
 * `memory` / `maxInstances` / `timeZone` and caps the amount of work done per
 * run so one slow sweep can't monopolise the scheduler slot or fan the
 * function out. It reaps the debris the live PLC workspace deliberately leaves
 * behind so the canonical write paths stay cheap and lock-free:
 *
 *   (a) **Empty synced groups** — `synced_quizzes` / `synced_video_activities`
 *       docs whose `participants` map is empty. `detachPlcSyncLinkage` (and the
 *       `leaveSynced*Group` handlers) intentionally LEAVE an emptied group in
 *       place so a re-share resolves the doc rather than 404; this job is the
 *       backstop that finally deletes a group nobody re-shares. We carry the
 *       existing orphan-logging posture (a per-category summary) so the rate is
 *       observable in Cloud Logging.
 *
 *   (b) **Stale activity events** — `plcs/{id}/activity/{eventId}` older than
 *       ~90 days. The activity feed is append-only and bounded on read
 *       (`limit(50)`); this trims the long tail so the collection doesn't grow
 *       without bound (§3.4).
 *
 *   (c) **Stale presence docs** — `plcs/{id}/presence/{uid}` whose
 *       `lastActiveAt` is older than ~5 min. Clients best-effort delete their
 *       own presence on `pagehide`, but an abandoned/crashed tab leaves a
 *       phantom heartbeat; this prunes them (Decision 2.1).
 *
 *   (d) **Expired soft-delete tombstones** — content docs whose `deletedAt` is
 *       older than 30 days, hard-deleted across every soft-deletable PLC
 *       subcollection (notes / todos / docs / quizzes / video_activities /
 *       assessments / meetings / comments). Clients only ever soft-delete (flip
 *       `deletedAt`); the firestore.rules forbid client hard-deletes of these,
 *       so the 30-day purge MUST be a server op (Decision 3.1).
 *
 *   (e) **Version-history overflow** — version snapshots under
 *       `synced_<kind>/{groupId}/versions` beyond the bounded cap. The
 *       client prune in `useSyncedQuizGroups` /
 *       `useSyncedVideoActivityGroups` is best-effort (fire-and-forget after
 *       publish); this sweeps any overflow that publish-time pruning missed
 *       (e.g. a publish that crashed before pruning).
 *
 * PLCs (and synced groups) are iterated via a PAGINATED collection scan
 * (startAfter cursor on document id, mirrors `plcWeeklyDigest`), so every PLC
 * up to the MAX_PLCS_PER_RUN safety ceiling is visited every run — not just
 * the first page. The sweep is also idempotent, so a run that hits the
 * ceiling (an unrealistically large tenant) picks up where pagination would
 * have continued on the next scheduled run.
 *
 * All time comparisons go through tolerant parsers: a field may be a Firestore
 * `Timestamp` (the canonical serverTimestamp write) OR a legacy numeric millis
 * value during the rollout window (§3.2). The pure decision helpers
 * (`isStalePresence`, `isExpiredTombstone`, `isEmptyGroup`, `toMillis`) are
 * exported so they can be unit-tested without an emulator.
 */

import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { adminAudioBucket, purgeRecording } from './plcRecordingCore';
import { mapWithConcurrency } from './utils/mapWithConcurrency';
import {
  PLC_DETACHED_SUBCOLLECTION,
  PLC_HEADER_COLLECTIONS,
} from './plcSyncJoinGuards';

// ───────────────────────── tunables (per-run caps) ─────────────────────────

/** Stale-presence threshold: heartbeat is ~45s, "who's here" window ~90s. */
export const STALE_PRESENCE_MS = 5 * 60 * 1000; // 5 minutes (Decision 2.1)

/** Activity-event retention window (§3.4). */
export const ACTIVITY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // ~90 days

/** Soft-delete tombstone grace before hard-delete (Decision 3.1). */
export const TOMBSTONE_GRACE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/** Bounded version-history depth (mirrors `VERSION_HISTORY_LIMIT` client-side). */
export const VERSION_HISTORY_LIMIT = 10;

/**
 * Overall safety ceiling on PLCs visited per run — a runaway guard, NOT an
 * expected limit. The sweep PAGINATES (PLC_PAGE_SIZE pages, startAfter
 * cursor — mirrors `plcWeeklyDigest`'s fix for the identical bug), so every
 * PLC up to this ceiling is covered every run; set far above any realistic
 * single-district tenant. Prior to this, a single un-paginated `.limit()`
 * page meant any PLC past the cap was silently never visited by ANY nightly
 * run (activity/presence/tombstones for it would grow unbounded forever).
 */
export const MAX_PLCS_PER_RUN = 5000;

/** Page size for the paginated PLC sweep (startAfter cursor on document id). */
export const PLC_PAGE_SIZE = 200;

/**
 * Overall safety ceiling on synced groups (per collection) visited per run —
 * same rationale as `MAX_PLCS_PER_RUN`. The empty-group reap and
 * version-overflow sweeps both paginate (GROUP_PAGE_SIZE pages, startAfter
 * cursor) so a group past the old single-page cap is no longer permanently
 * unreachable.
 */
export const MAX_GROUPS_PER_RUN = 5000;
/** Groups swept at once in the per-group pass, so 5,000 marker reads fit the timeout. */
export const GROUP_SWEEP_CONCURRENCY = 8;

/** Page size for the paginated synced-group sweeps (startAfter cursor on document id). */
export const GROUP_PAGE_SIZE = 500;

/**
 * Overall safety ceiling on docs scanned PER CATEGORY PER PLC PER RUN — a
 * runaway guard, NOT an expected limit. Each of the three per-PLC sweeps
 * (activity / presence / each soft-delete subcollection) PAGINATES
 * (startAfter cursor on document id, CATEGORY_PAGE_SIZE per page) up to this
 * ceiling, so every doc in the subcollection is visited every run — not just
 * a single arbitrary first page. Without pagination here, a subcollection
 * that grew past one page would strand any doc outside it forever: with no
 * `orderBy`, the fetched page is implicitly ordered by doc id, which is
 * unrelated to `createdAt`/`lastActiveAt`/`deletedAt` age, so nothing
 * guarantees the genuinely-stale docs fall inside that first slice, and no
 * cursor ever advanced across runs to reach the rest. Same bug class already
 * fixed for cross-PLC iteration (`MAX_PLCS_PER_RUN`) and the synced-group
 * sweep (`MAX_GROUPS_PER_RUN`) — just missed one level deeper, inside a
 * single PLC's own subcollections.
 */
export const MAX_CATEGORY_SCAN_PER_PLC = 5000;

/** Page size for the paginated per-PLC category sweeps (startAfter cursor on document id). */
export const CATEGORY_PAGE_SIZE = 500;

/**
 * Overall safety ceiling on version-overflow snapshots deleted PER GROUP PER
 * RUN — same rationale as the other `MAX_*_PER_RUN` ceilings. Before this,
 * `sweepVersionOverflow` read the ENTIRE `versions` subcollection into memory
 * with an un-bounded `.get()` and sorted it client-side — the one sweep in
 * this file with no ceiling at all. In steady state the client prunes to
 * `VERSION_HISTORY_LIMIT` after every publish so this rarely matters, but a
 * group whose prune has been failing (e.g. a long-broken client) can carry an
 * unbounded backlog, and this sweep runs BEFORE the per-PLC loop with no
 * try/catch around it — an unbounded read/sort on one pathological group can
 * throw or exhaust the function's pinned 256MiB budget and abort the whole
 * run before a single PLC's activity/presence/tombstone sweep even starts.
 * Bounding the per-group delete keeps one bad group from starving every
 * other group and PLC in the run; leftover overflow is picked up next run
 * (the sweep is idempotent, same as every other ceiling in this file).
 */
export const MAX_VERSIONS_SCAN_PER_GROUP = 5000;

/** Firestore caps a batch at 500 ops; chunk below that defensively. */
const BATCH_CHUNK = 250;

/**
 * Every PLC subcollection that carries the optional `deletedAt` soft-delete
 * tombstone (firestore.rules `plcSubDeletedAtOk`). The 30-day hard-delete
 * sweeps each of these. `assessments`/`meetings` are included per the task
 * even though their client soft-delete posture varies — a tombstone older
 * than the grace window is always safe to purge.
 */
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

/** The two canonical synced-group collections + their version subcollection. */
export const SYNCED_GROUP_COLLECTIONS = [
  'synced_quizzes',
  'synced_video_activities',
] as const;

// ───────────────────────── pure decision helpers ───────────────────────────

/**
 * Tolerant millis extraction. Accepts a Firestore `Timestamp` (has
 * `.toMillis()`), a raw number (legacy rollout value), or anything else
 * (treated as 0 → "epoch", i.e. always-stale / always-expired). Returns 0 for
 * null/undefined/malformed so a missing timestamp never blocks a sweep.
 */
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

/**
 * A presence doc is stale when its `lastActiveAt` is older than
 * `STALE_PRESENCE_MS` relative to `now`. A missing/malformed `lastActiveAt`
 * parses to 0 and is therefore stale (an abandoned doc with no heartbeat).
 */
export function isStalePresence(
  lastActiveAt: unknown,
  now: number,
  thresholdMs: number = STALE_PRESENCE_MS
): boolean {
  return now - toMillis(lastActiveAt) > thresholdMs;
}

/**
 * A soft-delete tombstone is expired (hard-deletable) when `deletedAt` is set
 * (non-null) AND older than `graceMs` relative to `now`. A null/absent
 * `deletedAt` means the doc is LIVE (or restored) and must never be purged —
 * this is the load-bearing guard that keeps GC from eating active content.
 */
export function isExpiredTombstone(
  deletedAt: unknown,
  now: number,
  graceMs: number = TOMBSTONE_GRACE_MS,
  lastWriteMs?: number
): boolean {
  if (deletedAt === null || deletedAt === undefined) return false;
  const ms = toMillis(deletedAt);
  if (ms <= 0) return false; // malformed → don't risk deleting live content
  // deletedAt is client-written; the server-observed last write keeps a backdated value from skipping the grace window.
  const since = Math.max(ms, lastWriteMs ?? 0);
  return now - since > graceMs;
}

/**
 * An activity event is stale when its `createdAt` is older than `retentionMs`.
 * A missing/malformed `createdAt` parses to 0 and is therefore stale (a
 * legacy/garbage event with no timestamp is safe to trim).
 */
export function isStaleActivity(
  createdAt: unknown,
  now: number,
  retentionMs: number = ACTIVITY_RETENTION_MS
): boolean {
  return now - toMillis(createdAt) > retentionMs;
}

/**
 * A synced group is empty (reapable) when its `participants` map has no keys.
 * Tolerant of a missing/non-object `participants` field (treated as empty).
 */
export function isEmptyGroup(group: {
  participants?: unknown;
  districtItemId?: unknown;
}): boolean {
  // District library canonicals have no team; teachers' copies and live sessions still read them.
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

// ───────────────────────── sweep helpers (I/O) ─────────────────────────────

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

/** Batched delete of an arbitrary set of doc refs (chunked under the 500 cap). */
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

const HEADER_MARKER_PREFIX = 'hdr:';
const HEADER_COLLECTIONS: readonly string[] = [
  ...PLC_HEADER_COLLECTIONS.quiz,
  ...PLC_HEADER_COLLECTIONS['video-activity'],
];

interface MarkerPrune {
  live: number;
  removed: number;
  /** Markers left after pruning, so a reaped group takes them along. */
  remaining: admin.firestore.DocumentReference[];
}

/** Removes a group's header detach markers whose PLC header is gone; a failed read keeps the group (live 1). */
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

/**
 * Reap empty synced groups across both canonical collections. A group is
 * deleted only when its `participants` map is empty (no teacher still shares
 * it). Paginated (startAfter cursor on document id) so every group up to
 * `MAX_GROUPS_PER_RUN` is visited, not just the first `GROUP_PAGE_SIZE` —
 * a single un-paginated page silently starved any group past the cap forever.
 */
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
        // A live PLC header marker means a teammate can still join through it.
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
        total += await deleteRefs(db, reapable);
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

/**
 * Trim version-history overflow under a single synced group. Keeps the
 * newest `VERSION_HISTORY_LIMIT` snapshots (by the numeric `version` field —
 * every version doc is written with `version is int` per firestore.rules) and
 * deletes the rest, bounded by `MAX_VERSIONS_SCAN_PER_GROUP` per run.
 *
 * Sorts and skips the kept head SERVER-SIDE via `orderBy('version',
 * 'desc').offset(VERSION_HISTORY_LIMIT)` rather than fetching the whole
 * subcollection and sorting in memory — the prior approach had no ceiling at
 * all (see `MAX_VERSIONS_SCAN_PER_GROUP`). This intentionally does NOT mirror
 * `fetchCategoryPaginated`'s doc-id `startAfter` cursor: doc ids here are
 * stringified version numbers, so string-order pagination ("1","10","11",...)
 * does not match numeric recency, and a capped doc-id page could delete the
 * wrong (non-oldest) snapshots. Ordering by the real numeric field avoids
 * that trap entirely. Defensive: the client prunes after each publish, so
 * this usually finds nothing.
 *
 * TRADE-OFF: `orderBy('version')` silently excludes any doc that lacks the
 * `version` field entirely (Firestore's field-orderBy semantics, not a bug
 * here) — such a doc would neither be counted nor deleted, and would
 * accumulate forever instead of being pruned. The prior unbounded-`.get()`
 * implementation handled this deliberately (non-numeric ids sorted as
 * oldest, pruned first). This is an accepted, verified-unreachable trade:
 * the sole writer (`useSyncedQuizGroups.ts`/`useSyncedVideoActivityGroups.ts`
 * `writeVersionSnapshot`) always constructs a full `PlcVersionSnapshot`
 * (`version: number` is non-optional in `types.ts`) and writes it via a
 * full `setDoc` (never a partial `updateDoc`), so no code path can produce
 * a fieldless version doc. `firestore.rules`' `version is int` constraint
 * only covers this same client path — it's corroborating evidence, not the
 * primary guarantee. If a future writer (e.g. a migration script or a new
 * Admin-SDK caller) can create a version doc without this field, that
 * writer must be fixed rather than this sweep re-widened to compensate.
 */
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

/**
 * Paginates an arbitrary subcollection up to `MAX_CATEGORY_SCAN_PER_PLC`,
 * `CATEGORY_PAGE_SIZE` docs at a time, via a `startAfter` cursor on
 * `orderBy(FieldPath.documentId())`. See `MAX_CATEGORY_SCAN_PER_PLC` for why
 * a single un-paginated page silently stranded docs outside an
 * effectively-arbitrary doc-id window once a subcollection grew past one page.
 */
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

/**
 * Per-PLC sweep: activity-event trim, stale-presence prune, expired-tombstone
 * hard-delete across every soft-deletable subcollection. Returns the per-PLC
 * deletion counts. Each category is independently bounded.
 */
async function sweepPlc(
  db: Firestore,
  plcRef: admin.firestore.DocumentReference,
  now: number,
  purge: PurgeRecording
): Promise<
  Omit<CategoryCounts, 'emptyGroups' | 'versionOverflow' | 'staleHeaderMarkers'>
> {
  // (b) Activity events older than ~90 days. Query by createdAt where the
  // index allows; fall back to a bounded scan + client filter so the sweep
  // works even before a composite index exists.
  const activityDocs = await fetchCategoryPaginated(
    plcRef.collection('activity')
  );
  const staleActivity = activityDocs
    .filter((d: QueryDocSnap) => isStaleActivity(d.data().createdAt, now))
    .map((d: QueryDocSnap) => d.ref);

  // (c) Presence docs whose lastActiveAt is older than ~5 min.
  const presenceDocs = await fetchCategoryPaginated(
    plcRef.collection('presence')
  );
  const stalePresence = presenceDocs
    .filter((d: QueryDocSnap) => isStalePresence(d.data().lastActiveAt, now))
    .map((d: QueryDocSnap) => d.ref);

  // (d) Expired soft-delete tombstones across every soft-deletable subcollection.
  const expiredTombstones: admin.firestore.DocumentReference[] = [];
  const liveAssessmentIds = new Set<string>();
  // Null when the notes scan hit its ceiling, so recordings are never judged against a partial list.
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

  // (f) Aggregates whose assessment is tombstoned or gone (server-only docs, safe to drop).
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

/** (g) Meeting recordings whose note no longer exists (purged above or earlier): audio, transcript and doc. */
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
    // A recording without a readable noteId is left alone rather than guessed at.
    if (typeof noteId !== 'string' || noteId === '') continue;
    if (liveNoteIds.has(noteId)) continue;
    // Re-read before an irreversible purge: the note may have been created after the scan.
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

/**
 * Core sweep, extracted from the scheduler wrapper so it can be exercised
 * directly in tests against a stub / emulator Firestore without invoking
 * `onSchedule`. Iterates a bounded page of PLCs and runs every category.
 */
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

  // (a) + (e) operate on the canonical synced-group collections (PLC-independent).
  const prunedGroups = new Set<string>();
  counts.emptyGroups = await sweepEmptyGroups(db, counts, prunedGroups);
  for (const collection of SYNCED_GROUP_COLLECTIONS) {
    // Paginated (startAfter cursor on document id) — mirrors sweepEmptyGroups
    // above. A single un-paginated page silently skipped every group past
    // GROUP_PAGE_SIZE, forever (that group's version-history overflow would
    // never be trimmed by any run).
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

  // (b) + (c) + (d) are per-PLC. Paginated (startAfter cursor on document id,
  // mirrors `plcWeeklyDigest`'s fix for the identical bug) so EVERY PLC is
  // covered, not just the first page — bounded by MAX_PLCS_PER_RUN (runaway
  // guard) and the function timeout. A single un-paginated page silently
  // skipped any PLC past the cap every run: its activity/presence/tombstones
  // would grow unbounded forever since no nightly run would ever reach it.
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
    // Nightly at 03:15 America/Chicago — off-peak so a long sweep never
    // collides with classroom hours.
    schedule: '15 3 * * *',
    timeZone: 'America/Chicago',
    // Cost posture (PRD §5/§8): a bounded scan with batched deletes. Pin
    // memory + cap concurrency so the nightly job can never fan out.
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
