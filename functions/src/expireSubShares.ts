import { onSchedule } from 'firebase-functions/v2/scheduler';
import axios from 'axios';
import * as admin from './firebaseAdmin';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from './secrets';
import { safeErr } from './safeLog';

const SHARE_SUBCOLLECTIONS = ['boards', 'content', 'keys'] as const;

export const MAX_SWEEP_PER_RUN = 5000;

export const SWEEP_PAGE_SIZE = 500;

const ORPHAN_GRACE_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const ORPHAN_GRACE_MS = ORPHAN_GRACE_DAYS * DAY_MS;

const PENDING_REAPS = 'sub_share_pending_reaps';

export const SUB_SHARE_CLEANUPS = 'sub_share_cleanups';

export const CLEANUP_PENDING_FIELD = 'subShareCleanupsPending';

export async function setHostCleanupMarker(
  db: FirebaseFirestore.Firestore,
  hostUid: string,
  pending: boolean
): Promise<void> {
  try {
    await db.doc(`users/${hostUid}/userProfile/profile`).update({
      [CLEANUP_PENDING_FIELD]: pending
        ? true
        : admin.firestore.FieldValue.delete(),
    });
  } catch (err) {
    console.warn(
      `[expireSubShares] cleanup marker for host ${hostUid} not saved:`,
      safeErr(err)
    );
  }
}

export async function clearHostMarkerIfDone(
  db: FirebaseFirestore.Firestore,
  hostUid: string
): Promise<void> {
  const left = await db
    .collection(SUB_SHARE_CLEANUPS)
    .where('hostUid', '==', hostUid)
    .limit(1)
    .get();
  if (left.empty) await setHostCleanupMarker(db, hostUid, false);
}

type ShareCollection = 'shared_boards' | 'shared_collections';

export interface SubShareCleanupRecord {
  collection: ShareCollection;
  shareId: string;
  hostUid: string | null;
  expiresAt: number;
  movedAt: number;
  triedAt: number;
  driveGrants: Array<{ fileId: string; permissionId: string }>;
  namesFileId?: string;
}

interface SubstituteShareData {
  intendedMode?: string;
  expiresAt?: number;
  originalAuthor?: string;
  driveGrants?: Array<{
    email?: string;
    fileId?: string;
    permissionId?: string;
  }>;
}

type ExpiredDocSnap =
  FirebaseFirestore.QueryDocumentSnapshot<FirebaseFirestore.DocumentData>;

interface SweepResult {
  deleted: number;
  inGrace: number;
  orphanedGrants: number;
}

export interface GrantRevoker {
  getAccessToken: (hostUid: string) => Promise<string | null>;
  getPermission: (
    token: string,
    fileId: string,
    permissionId: string
  ) => Promise<{ type?: string; role?: string } | null>;
  deletePermission: (
    token: string,
    fileId: string,
    permissionId: string
  ) => Promise<void>;
  fileIsReadable: (token: string, fileId: string) => Promise<boolean>;
  tokenBelongsToHost: (token: string, hostUid: string) => Promise<boolean>;
  getFileName: (token: string, fileId: string) => Promise<string | null>;
  trashFile: (token: string, fileId: string) => Promise<void>;
  notifyHost: (
    hostUid: string,
    shareKey: string,
    grantCount: number
  ) => Promise<boolean>;
}

const NO_REVOKER: GrantRevoker = {
  getAccessToken: () => Promise.resolve(null),
  getPermission: () => Promise.resolve(null),
  deletePermission: () => Promise.resolve(),
  fileIsReadable: () => Promise.resolve(false),
  tokenBelongsToHost: () => Promise.resolve(false),
  getFileName: () => Promise.resolve(null),
  trashFile: () => Promise.resolve(),
  notifyHost: () => Promise.resolve(false),
};

const DRIVE_BUDGET_MS = 300_000;

const TOKEN_ERROR = Symbol('tokenError');

type RevokeOutcome =
  'revoked' | 'out-of-time' | 'token-error' | 'needs-host' | 'failed';

interface RevokeContext {
  revoker: GrantRevoker;
  deadline: number;
  tokens: Map<string, Promise<string | null | typeof TOKEN_ERROR>>;
  live: Map<string, Promise<Set<string>>>;
  hostAccount: Map<string, Promise<boolean>>;
  movedThisRun: Set<string>;
}

function livePermissionIds(
  db: FirebaseFirestore.Firestore,
  ctx: RevokeContext,
  hostUid: string,
  now: number
): Promise<Set<string>> {
  let hit = ctx.live.get(hostUid);
  if (!hit) {
    hit = Promise.all([
      db
        .collection('shared_boards')
        .where('originalAuthor', '==', hostUid)
        .where('intendedMode', '==', 'substitute')
        .get(),
      db
        .collection('shared_collections')
        .where('hostUid', '==', hostUid)
        .where('intendedMode', '==', 'substitute')
        .get(),
    ]).then((snaps) => {
      const ids = new Set<string>();
      for (const d of snaps.flatMap((s) => s.docs)) {
        const data = d.data() as SubstituteShareData;
        if (!((data.expiresAt ?? 0) > now)) continue;
        for (const g of Array.isArray(data.driveGrants) ? data.driveGrants : [])
          if (g?.fileId && g.permissionId)
            ids.add(`${g.fileId}:${g.permissionId}`);
      }
      return ids;
    });
    ctx.live.set(hostUid, hit);
  }
  return hit;
}

function tokenIsHostAccount(
  ctx: RevokeContext,
  token: string,
  hostUid: string
): Promise<boolean> {
  let hit = ctx.hostAccount.get(hostUid);
  if (!hit) {
    hit = ctx.revoker.tokenBelongsToHost(token, hostUid);
    ctx.hostAccount.set(hostUid, hit);
  }
  return hit;
}

function sharedRosterFileIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((r) => {
    const fileId = (r as { driveFileId?: unknown } | null)?.driveFileId;
    return typeof fileId === 'string' && fileId ? [fileId] : [];
  });
}

async function revokeShareGrants(
  db: FirebaseFirestore.Firestore,
  ctx: RevokeContext,
  shareId: string,
  hostUid: string | undefined,
  grants: NonNullable<SubstituteShareData['driveGrants']>,
  namesFileId: string | undefined,
  now: number,
  rosterFileIds: string[] = []
): Promise<RevokeOutcome> {
  if (!hostUid) return 'needs-host';
  if (Date.now() > ctx.deadline) return 'out-of-time';
  let tokenP = ctx.tokens.get(hostUid);
  if (!tokenP) {
    tokenP = ctx.revoker.getAccessToken(hostUid).catch((err) => {
      console.warn(
        `[expireSubShares] no Drive token for ${hostUid}:`,
        safeErr(err)
      );
      return TOKEN_ERROR;
    });
    ctx.tokens.set(hostUid, tokenP);
  }
  const token = await tokenP;
  if (token === TOKEN_ERROR) return 'token-error';
  if (!token) return 'needs-host';
  try {
    const live = await livePermissionIds(db, ctx, hostUid, now);
    for (const g of grants) {
      if (!g?.fileId || !g.permissionId) continue;
      if (live.has(`${g.fileId}:${g.permissionId}`)) continue;
      const perm = await ctx.revoker.getPermission(
        token,
        g.fileId,
        g.permissionId
      );
      if (!perm) {
        if (
          !(await ctx.revoker.fileIsReadable(token, g.fileId)) &&
          !(await tokenIsHostAccount(ctx, token, hostUid))
        ) {
          throw new Error(
            `permission ${g.permissionId} not found and file ${g.fileId} is not readable with a token of another Google account`
          );
        }
        continue;
      }
      if (perm.type !== 'user' || perm.role !== 'reader') continue;
      await ctx.revoker.deletePermission(token, g.fileId, g.permissionId);
    }
    if (namesFileId) {
      const name = await ctx.revoker.getFileName(token, namesFileId);
      if (name === `${shareId}-names.json`) {
        await ctx.revoker.trashFile(token, namesFileId);
      }
    }
    for (const fileId of new Set([
      ...grants.map((g) => g?.fileId),
      ...rosterFileIds,
    ])) {
      if (!fileId) continue;
      try {
        const name = await ctx.revoker.getFileName(token, fileId);
        if (name?.startsWith(`${shareId}-roster-`) && name.endsWith('.json')) {
          await ctx.revoker.trashFile(token, fileId);
        }
      } catch (err) {
        console.warn(
          `[expireSubShares] class list copy ${fileId} of share ${shareId} not trashed:`,
          safeErr(err)
        );
      }
    }
    return 'revoked';
  } catch (err) {
    console.warn(
      `[expireSubShares] Drive revoke failed for share ${shareId}:`,
      safeErr(err)
    );
    return 'failed';
  }
}

async function fetchExpiredDocsPaginated(
  db: FirebaseFirestore.Firestore,
  collectionName: string,
  now: number
): Promise<ExpiredDocSnap[]> {
  const results: ExpiredDocSnap[] = [];
  let lastDoc: ExpiredDocSnap | undefined;
  while (results.length < MAX_SWEEP_PER_RUN) {
    const pageLimit = Math.min(
      SWEEP_PAGE_SIZE,
      MAX_SWEEP_PER_RUN - results.length
    );
    let query = db
      .collection(collectionName)
      .where('intendedMode', '==', 'substitute')
      .where('expiresAt', '<=', now)
      .orderBy('expiresAt', 'asc')
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(pageLimit);
    if (lastDoc) query = query.startAfter(lastDoc);
    const page = await query.get();
    if (page.empty) break;
    results.push(...page.docs);
    lastDoc = page.docs[page.docs.length - 1];
    if (page.size < pageLimit) break;
  }
  if (results.length >= MAX_SWEEP_PER_RUN) {
    console.warn(
      `[expireSubShares] hit MAX_SWEEP_PER_RUN ceiling (${MAX_SWEEP_PER_RUN}) for ${collectionName} — raise it or shard the sweep`
    );
  }
  return results;
}

const REAP_PAGE_SIZE = 200;
const MAX_REAP_PAGES_PER_SHARE = 25;
const PENDING_REAP_BUDGET_MS = 120_000;

async function reapSubcollections(
  db: FirebaseFirestore.Firestore,
  parent: FirebaseFirestore.DocumentReference
): Promise<boolean> {
  let pagesLeft = MAX_REAP_PAGES_PER_SHARE;
  for (const name of SHARE_SUBCOLLECTIONS) {
    for (;;) {
      if (pagesLeft <= 0) return false;
      pagesLeft -= 1;
      const page = await parent
        .collection(name)
        .select()
        .limit(REAP_PAGE_SIZE)
        .get();
      if (page.empty) break;
      const batch = db.batch();
      for (const b of page.docs) batch.delete(b.ref);
      await batch.commit();
      if (page.size < REAP_PAGE_SIZE) break;
    }
  }
  return true;
}

async function reapAndClearMarker(
  db: FirebaseFirestore.Firestore,
  parent: FirebaseFirestore.DocumentReference
): Promise<void> {
  try {
    if (await reapSubcollections(db, parent)) {
      await db.collection(PENDING_REAPS).doc(parent.id).delete();
    } else {
      console.warn(
        `[expireSubShares] share ${parent.id} has more subcollection docs than one run reaps; continuing next run`
      );
    }
  } catch (err) {
    console.warn(
      `[expireSubShares] reap of share ${parent.id} failed; retrying next run:`,
      safeErr(err)
    );
  }
}

async function reapPendingCollections(
  db: FirebaseFirestore.Firestore
): Promise<void> {
  const stopAt = Date.now() + PENDING_REAP_BUDGET_MS;
  const pending = await db
    .collection(PENDING_REAPS)
    .limit(SWEEP_PAGE_SIZE)
    .get();
  for (const marker of pending.docs) {
    if (Date.now() > stopAt) {
      console.warn(
        '[expireSubShares] pending reaps over budget; the rest wait for the next run'
      );
      break;
    }
    try {
      const parent = db.collection('shared_collections').doc(marker.id);
      if ((await parent.get()).exists) await marker.ref.delete();
      else await reapAndClearMarker(db, parent);
    } catch (err) {
      console.warn(
        `[expireSubShares] pending reap ${marker.id} failed; retrying next run:`,
        safeErr(err)
      );
    }
  }
}

function revocableGrants(
  grants: NonNullable<SubstituteShareData['driveGrants']>
): SubShareCleanupRecord['driveGrants'] {
  return grants.flatMap((g) =>
    g?.fileId && g.permissionId
      ? [{ fileId: g.fileId, permissionId: g.permissionId }]
      : []
  );
}

function cleanupRecordId(collectionName: ShareCollection, shareId: string) {
  return `${collectionName}-${shareId}`;
}

async function moveToCleanupRecord(
  db: FirebaseFirestore.Firestore,
  ctx: RevokeContext,
  collectionName: ShareCollection,
  shareId: string,
  host: string | undefined,
  expiresAt: number,
  grants: NonNullable<SubstituteShareData['driveGrants']>,
  namesFileId: string | undefined,
  now: number
): Promise<boolean> {
  const record: SubShareCleanupRecord = {
    collection: collectionName,
    shareId,
    hostUid: host ?? null,
    expiresAt,
    movedAt: now,
    triedAt: now,
    driveGrants: revocableGrants(grants),
    ...(namesFileId ? { namesFileId } : {}),
  };
  const id = cleanupRecordId(collectionName, shareId);
  try {
    await db.collection(SUB_SHARE_CLEANUPS).doc(id).set(record);
    ctx.movedThisRun.add(id);
    if (host) await setHostCleanupMarker(db, host, true);
    return true;
  } catch (err) {
    console.warn(
      `[expireSubShares] could not write the cleanup record for ${collectionName} share ${shareId}; keeping the share:`,
      safeErr(err)
    );
    return false;
  }
}

async function retryCleanupRecords(
  db: FirebaseFirestore.Firestore,
  ctx: RevokeContext,
  now: number
): Promise<{ cleared: number; kept: number }> {
  ctx.live.clear();
  const records = await db
    .collection(SUB_SHARE_CLEANUPS)
    .orderBy('triedAt', 'asc')
    .limit(SWEEP_PAGE_SIZE)
    .get();
  let cleared = 0;
  let kept = 0;
  const markedHosts = new Set<string>();
  const clearedHosts = new Set<string>();
  for (const rec of records.docs) {
    if (ctx.movedThisRun.has(rec.id)) continue;
    const data = rec.data() as Partial<SubShareCleanupRecord>;
    const grants = Array.isArray(data.driveGrants) ? data.driveGrants : [];
    const shareId = typeof data.shareId === 'string' ? data.shareId : rec.id;
    const outcome = await revokeShareGrants(
      db,
      ctx,
      shareId,
      typeof data.hostUid === 'string' ? data.hostUid : undefined,
      grants,
      typeof data.namesFileId === 'string' ? data.namesFileId : undefined,
      now
    );
    if (outcome !== 'revoked') {
      kept += 1;
      if (outcome !== 'out-of-time') {
        await rec.ref.update({ triedAt: now }).catch((err) => {
          console.warn(
            `[expireSubShares] cleanup record ${rec.id} retry time not saved:`,
            safeErr(err)
          );
        });
        if (
          typeof data.hostUid === 'string' &&
          !markedHosts.has(data.hostUid)
        ) {
          markedHosts.add(data.hostUid);
          await setHostCleanupMarker(db, data.hostUid, true);
        }
      }
      continue;
    }
    try {
      await rec.ref.delete();
      cleared += 1;
      if (typeof data.hostUid === 'string') clearedHosts.add(data.hostUid);
    } catch (err) {
      kept += 1;
      console.warn(
        `[expireSubShares] cleanup record ${rec.id} revoked but not deleted; retrying next run:`,
        safeErr(err)
      );
    }
  }
  for (const host of clearedHosts) {
    if (markedHosts.has(host)) continue;
    await clearHostMarkerIfDone(db, host).catch((err) => {
      console.warn(
        `[expireSubShares] cleanup marker check for host ${host} failed:`,
        safeErr(err)
      );
    });
  }
  if (records.size > 0) {
    console.log(
      `[expireSubShares] cleanup records: ${cleared} revoked and cleared, ${kept} still waiting for the host to connect Drive`
    );
  }
  return { cleared, kept };
}

async function sweepCollection(
  db: FirebaseFirestore.Firestore,
  collectionName: ShareCollection,
  now: number,
  hostField: 'originalAuthor' | 'hostUid',
  deleteBoardsSubcollection: boolean,
  ctx: RevokeContext
): Promise<SweepResult> {
  if (deleteBoardsSubcollection) await reapPendingCollections(db);
  const expiredDocs = await fetchExpiredDocsPaginated(db, collectionName, now);

  if (expiredDocs.length === 0) {
    console.log(`[expireSubShares] no expired substitute ${collectionName}`);
    return { deleted: 0, inGrace: 0, orphanedGrants: 0 };
  }

  const readyToDelete: ExpiredDocSnap[] = [];
  const notifyAfterDelete = new Map<
    string,
    { host: string | undefined; grantCount: number }
  >();
  let stillInGrace = 0;
  let orphanedGrantCount = 0;

  for (const doc of expiredDocs) {
    const data = doc.data() as SubstituteShareData & {
      hostUid?: string;
      namesFileId?: unknown;
      sharedRosters?: unknown;
    };
    const grants = Array.isArray(data.driveGrants) ? data.driveGrants : [];
    const expiredAt = typeof data.expiresAt === 'number' ? data.expiresAt : 0;
    const rawHost = data[hostField];
    const host = typeof rawHost === 'string' ? rawHost : undefined;

    if (grants.length > 0) {
      const namesFileId =
        deleteBoardsSubcollection && typeof data.namesFileId === 'string'
          ? data.namesFileId
          : undefined;
      const outcome = await revokeShareGrants(
        db,
        ctx,
        doc.id,
        host,
        grants,
        namesFileId,
        now,
        sharedRosterFileIds(data.sharedRosters)
      );
      if (outcome !== 'revoked') {
        if (
          outcome === 'out-of-time' ||
          outcome === 'token-error' ||
          expiredAt > now - ORPHAN_GRACE_MS
        ) {
          stillInGrace += 1;
          continue;
        }
        const toRevoke = revocableGrants(grants);
        if (toRevoke.length > 0 || namesFileId) {
          const moved = await moveToCleanupRecord(
            db,
            ctx,
            collectionName,
            doc.id,
            host,
            expiredAt,
            grants,
            namesFileId,
            now
          );
          if (!moved) {
            stillInGrace += 1;
            continue;
          }
          orphanedGrantCount += toRevoke.length;
          notifyAfterDelete.set(doc.id, {
            host,
            grantCount: toRevoke.length,
          });
        }
      }
    }
    readyToDelete.push(doc);
  }

  if (readyToDelete.length === 0) {
    console.log(
      `[expireSubShares] ${stillInGrace} expired ${collectionName} in grace window — waiting for host to clean up`
    );
    return {
      deleted: 0,
      inGrace: stillInGrace,
      orphanedGrants: orphanedGrantCount,
    };
  }

  if (deleteBoardsSubcollection) {
    await Promise.all(
      readyToDelete.map((doc) =>
        db.collection(PENDING_REAPS).doc(doc.id).set({ markedAt: now })
      )
    );
  }

  const deletedDocs: ExpiredDocSnap[] = [];
  const DELETE_CONCURRENCY = 20;
  for (let i = 0; i < readyToDelete.length; i += DELETE_CONCURRENCY) {
    const group = readyToDelete.slice(i, i + DELETE_CONCURRENCY);
    const results = await Promise.all(
      group.map(async (doc) => {
        try {
          await doc.ref.delete({ lastUpdateTime: doc.updateTime });
          return true;
        } catch (err) {
          const code = (err as { code?: unknown }).code;
          if (code !== 9 && code !== 5) throw err;
          console.warn(
            `[expireSubShares] skipped ${collectionName} share ${doc.id}: changed since the query`
          );
          return false;
        }
      })
    );
    await Promise.all(
      group.flatMap((doc, k) => {
        if (results[k]) {
          deletedDocs.push(doc);
          return [];
        }
        return deleteBoardsSubcollection
          ? [db.collection(PENDING_REAPS).doc(doc.id).delete()]
          : [];
      })
    );
  }
  const deleted = deletedDocs.length;

  for (const doc of deletedDocs) {
    const pending = notifyAfterDelete.get(doc.id);
    if (!pending) continue;
    const recordId = cleanupRecordId(collectionName, doc.id);
    const notified =
      pending.host !== undefined
        ? await ctx.revoker
            .notifyHost(pending.host, recordId, pending.grantCount)
            .catch((err) => {
              console.warn(
                `[expireSubShares] host email failed:`,
                safeErr(err)
              );
              return false;
            })
        : false;
    console.warn(
      `[expireSubShares] moved ${pending.grantCount} unrevoked Drive permissions of ${collectionName} share ${doc.id} ` +
        `(host ${pending.host}) to ${SUB_SHARE_CLEANUPS}/${recordId} and deleted the share` +
        `${notified ? ' (host emailed)' : ''}`
    );
  }

  if (deleteBoardsSubcollection) {
    const BOARD_CLEANUP_CONCURRENCY = 10;
    for (let i = 0; i < deletedDocs.length; i += BOARD_CLEANUP_CONCURRENCY) {
      const group = deletedDocs.slice(i, i + BOARD_CLEANUP_CONCURRENCY);
      await Promise.all(group.map((doc) => reapAndClearMarker(db, doc.ref)));
    }
  }

  console.log(
    `[expireSubShares] deleted ${deleted} expired substitute ${collectionName} ` +
      `(${stillInGrace} still in ${ORPHAN_GRACE_DAYS}-day grace window; ` +
      `${orphanedGrantCount} unrevoked Drive permissions moved to cleanup records)`
  );
  return { deleted, inGrace: stillInGrace, orphanedGrants: orphanedGrantCount };
}

export async function runExpireSubShares(
  db: FirebaseFirestore.Firestore,
  now: number = Date.now(),
  revoker: GrantRevoker = NO_REVOKER
): Promise<{
  boards: SweepResult;
  collections: SweepResult;
  cleanups: { cleared: number; kept: number };
}> {
  const ctx: RevokeContext = {
    revoker,
    deadline: Date.now() + DRIVE_BUDGET_MS,
    tokens: new Map(),
    live: new Map(),
    hostAccount: new Map(),
    movedThisRun: new Set(),
  };
  const [boardsResult, collectionsResult] = await Promise.allSettled([
    sweepCollection(db, 'shared_boards', now, 'originalAuthor', false, ctx),
    sweepCollection(db, 'shared_collections', now, 'hostUid', true, ctx),
  ]);
  const cleanups = await retryCleanupRecords(db, ctx, now).catch((err) => {
    console.error(
      '[expireSubShares] cleanup record retry failed:',
      safeErr(err)
    );
    return { cleared: 0, kept: 0 };
  });
  const failures: unknown[] = [];
  if (boardsResult.status === 'rejected') {
    console.error(
      '[expireSubShares] shared_boards sweep failed:',
      safeErr(boardsResult.reason)
    );
    failures.push(boardsResult.reason);
  }
  if (collectionsResult.status === 'rejected') {
    console.error(
      '[expireSubShares] shared_collections sweep failed:',
      safeErr(collectionsResult.reason)
    );
    failures.push(collectionsResult.reason);
  }
  if (failures.length > 0) {
    throw new Error(
      `[expireSubShares] ${failures.length} sweep(s) failed; see logged reasons above.`
    );
  }
  return {
    boards: (boardsResult as PromiseFulfilledResult<SweepResult>).value,
    collections: (collectionsResult as PromiseFulfilledResult<SweepResult>)
      .value,
    cleanups,
  };
}

export const expireSubShares = onSchedule(
  {
    schedule: 'every 60 minutes',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    timeoutSeconds: 540,
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
  },
  async () => {
    const db = admin.firestore();
    await runExpireSubShares(db, Date.now(), driveGrantRevoker());
  }
);

const STUCK_CLEANUP_DAYS = 7;
const MAX_STUCK_LISTED = 50;
const STUCK_LOG_TAG = '[logStuckSubShareCleanups]';

export async function runLogStuckSubShareCleanups(
  db: FirebaseFirestore.Firestore,
  now: number = Date.now()
): Promise<{ total: number; stuck: number }> {
  const records = db.collection(SUB_SHARE_CLEANUPS);
  const [all, old, oldest] = await Promise.all([
    records.count().get(),
    records
      .where('movedAt', '<', now - STUCK_CLEANUP_DAYS * DAY_MS)
      .count()
      .get(),
    records
      .orderBy('movedAt')
      .limit(MAX_STUCK_LISTED)
      .select('collection', 'shareId', 'hostUid', 'movedAt')
      .get(),
  ]);
  const total = all.data().count;
  const stuck = old.data().count;
  const listed = oldest.docs.map((rec) => ({
    id: rec.id,
    data: rec.data() as SubShareCleanupRecord,
  }));
  const oldestMovedAt = listed[0]
    ? `, oldest movedAt ${new Date(listed[0].data.movedAt).toISOString()}`
    : '';
  const summary = `${STUCK_LOG_TAG} ${total} cleanup records waiting, ${stuck} older than ${STUCK_CLEANUP_DAYS} days${oldestMovedAt}`;
  if (stuck > 0) console.warn(summary);
  else console.log(summary);
  for (const { id, data } of listed) {
    console.log(
      `${STUCK_LOG_TAG} collection=${data.collection ?? 'unknown'} shareId=${data.shareId ?? id} hostUid=${data.hostUid ?? 'none'} ageDays=${Math.floor((now - data.movedAt) / DAY_MS)}`
    );
  }
  if (total > listed.length) {
    console.log(
      `${STUCK_LOG_TAG} ${total - listed.length} more records not listed`
    );
  }
  return { total, stuck };
}

export const logStuckSubShareCleanups = onSchedule(
  {
    schedule: '0 7 * * *',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    timeoutSeconds: 120,
  },
  async () => {
    try {
      await runLogStuckSubShareCleanups(admin.firestore());
    } catch (err) {
      console.error(`${STUCK_LOG_TAG} failed:`, safeErr(err));
      throw err;
    }
  }
);

const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_ABOUT = 'https://www.googleapis.com/drive/v3/about';
const DRIVE_TIMEOUT_MS = 10_000;

function is404(err: unknown): boolean {
  return axios.isAxiosError(err) && err.response?.status === 404;
}

export function driveGrantRevoker(): GrantRevoker {
  const auth = (token: string) => ({
    headers: { Authorization: `Bearer ${token}` },
    timeout: DRIVE_TIMEOUT_MS,
  });
  const permUrl = (fileId: string, permissionId: string) =>
    `${DRIVE_FILES}/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}`;
  const departed = new Set<string>();
  return {
    getAccessToken: async (hostUid) => {
      const { DRIVE_FILE_SCOPE, refreshGoogleAccessTokenForUid } =
        await import('./googleOAuth');
      const { isNeedsConsentError } = await import('./needsConsent');
      try {
        const { accessToken } = await refreshGoogleAccessTokenForUid(hostUid, {
          scope: DRIVE_FILE_SCOPE,
          keepStoredOnFailure: true,
        });
        return accessToken;
      } catch (err) {
        if (isNeedsConsentError(err)) return null;
        throw err;
      }
    },
    getPermission: async (token, fileId, permissionId) => {
      try {
        const res = await axios.get<{ type?: string; role?: string }>(
          permUrl(fileId, permissionId),
          {
            ...auth(token),
            params: { fields: 'id,type,role', supportsAllDrives: true },
          }
        );
        return res.data;
      } catch (err) {
        if (is404(err)) return null;
        throw err;
      }
    },
    deletePermission: async (token, fileId, permissionId) => {
      const { assertDevDriveWritable } = await import('./devDriveWriteGuard');
      await assertDevDriveWritable(token, fileId);
      try {
        await axios.delete(permUrl(fileId, permissionId), {
          ...auth(token),
          params: { supportsAllDrives: true },
        });
      } catch (err) {
        if (!is404(err)) throw err;
      }
    },
    fileIsReadable: async (token, fileId) => {
      try {
        await axios.get(`${DRIVE_FILES}/${encodeURIComponent(fileId)}`, {
          ...auth(token),
          params: { fields: 'id', supportsAllDrives: true },
        });
        return true;
      } catch (err) {
        if (is404(err)) return false;
        throw err;
      }
    },
    tokenBelongsToHost: async (token, hostUid) => {
      const [about, host] = await Promise.all([
        axios.get<{ user?: { emailAddress?: string } }>(DRIVE_ABOUT, {
          ...auth(token),
          params: { fields: 'user(emailAddress)' },
        }),
        admin.auth().getUser(hostUid),
      ]);
      const driveEmail = about.data.user?.emailAddress?.toLowerCase();
      return !!driveEmail && driveEmail === host.email?.toLowerCase();
    },
    getFileName: async (token, fileId) => {
      try {
        const res = await axios.get<{ name?: string; trashed?: boolean }>(
          `${DRIVE_FILES}/${encodeURIComponent(fileId)}`,
          {
            ...auth(token),
            params: { fields: 'name,trashed', supportsAllDrives: true },
          }
        );
        return res.data.trashed ? null : (res.data.name ?? null);
      } catch (err) {
        if (is404(err)) return null;
        throw err;
      }
    },
    trashFile: async (token, fileId) => {
      const { assertDevDriveWritable } = await import('./devDriveWriteGuard');
      await assertDevDriveWritable(token, fileId);
      await axios.patch(
        `${DRIVE_FILES}/${encodeURIComponent(fileId)}`,
        { trashed: true },
        { ...auth(token), params: { supportsAllDrives: true } }
      );
    },
    notifyHost: async (hostUid, shareKey) => {
      if (departed.has(hostUid)) return false;
      let email: string | undefined;
      try {
        email = (await admin.auth().getUser(hostUid)).email;
      } catch (err) {
        if ((err as { code?: unknown }).code !== 'auth/user-not-found')
          throw err;
        departed.add(hostUid);
        return false;
      }
      if (!email) return false;
      try {
        await admin
          .firestore()
          .collection('mail')
          .doc(`sub-share-unrevoked-${shareKey}`)
          .create({
            to: [email],
            message: {
              subject: 'A substitute can still open your class lists',
              text:
                'A substitute share has ended. The substitute can still open some of your class list files. ' +
                'Open SpartBoard and connect Google Drive to remove this access.',
            },
          });
        return true;
      } catch (err) {
        if ((err as { code?: unknown }).code === 6) return false;
        throw err;
      }
    },
  };
}
