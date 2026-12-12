/**
 * Nightly ClassLink roster sync.
 *
 * Teachers' rosters drift the moment a student changes sections, and the only
 * fix today is a teacher remembering to click Sync. This runs unattended: for
 * every ClassLink-origin roster it re-reads the class from OneRoster, merges
 * it into the roster's Drive file, and reconciles the pin_index sidecar.
 *
 * It can only touch a roster whose teacher granted a server-side refresh
 * token (`users/{uid}/private/googleAuth`) — student names live in Drive, not
 * Firestore, so there is nothing to sync without one. Teachers without a
 * grant are counted and skipped, never failed.
 *
 * PII boundary: the Firestore roster doc stays name-free (see the contract on
 * `ClassRosterMeta`). Counts go to Firestore; the names of who was added or
 * removed are written into the Drive file alongside the students they concern.
 */

import * as admin from './firebaseAdmin';
import axios from 'axios';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from './secrets';
import {
  ClassLinkStudent,
  DEFAULT_CLASSLINK_ORG_ID,
  ONEROSTER_BASE,
  getOAuthHeaders,
} from './classlinkShared';
import {
  reconcileClassLinkStudents,
  ReconcileBlock,
  SyncStudent,
} from './classlinkRosterReconcile';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import { assertDevDriveWritable } from './devDriveWriteGuard';
import {
  loadTeacherClassIds,
  reconcileRosterPinIndex,
  recordRetiredPins,
  PIN_INDEX_MAX_ENTRIES,
  type CommitRosterPinIndexEntry,
} from './studentIdentity';
import { safeErr } from './safeLog';
import { recordClassMembers } from './classlinkClassMembers';
import {
  type ClassLinkCreds,
  isClassLinkSourceUnavailable,
  liveClassLinkCredsResolver,
} from './classlinkCredentials';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const API_TIMEOUT_MS = 20000;

/** Admin kill switch on the Previews tab. Absent doc == on; only a literal `enabled: false` stops it. */
export const SYNC_SETTINGS_PATH = 'admin_settings/classlink_sync';

/** Resume cursor lives on the same server-only doc as the kill switch. */
export interface SyncCursor {
  classId: string;
  path: string;
}

const ROSTER_PAGE_SIZE = 100;
const MAX_ROSTERS_PER_RUN = 500;
/** Stop early so a long run returns a summary instead of being killed at 540s. */
const RUN_BUDGET_MS = 8 * 60 * 1000;
/** OneRoster paging. 10 x 200 is far past any real class section. */
const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 10;

export interface RosterFileContent {
  students: SyncStudent[];
  groups?: { id: string; name: string; studentIds: string[] }[];
  defaultOverridesByStudentId?: Record<string, unknown>;
  lastSync?: {
    at: number;
    added: string[];
    removed: string[];
  };
}

export interface SyncSettings {
  enabled: boolean;
  /** Compute and log every change but write nothing. */
  dryRun: boolean;
}

export interface ClassLinkSyncDeps {
  getAccessToken: (uid: string) => Promise<string>;
  /** Classes ClassLink says the roster owner teaches; null when the owner is not a verified non-student teacher. Throws `ClassLinkSourceUnavailable` when the owner's district ClassLink can't be used. */
  getTaughtClassIds: (ownerUid: string) => Promise<ReadonlySet<string> | null>;
  /**
   * `complete: false` means the upstream list may be truncated. Because this
   * job REMOVES students absent from the response, a partial page must never
   * be reconciled — it would read as a mass departure of real students.
   */
  fetchClassStudents: (
    classId: string,
    ownerUid: string
  ) => Promise<{ students: ClassLinkStudent[]; complete: boolean }>;
  /** Remembers who ClassLink listed in the class, so results keep names after a student leaves. */
  recordClassMembers?: (
    teacherUid: string,
    classId: string,
    sourcedIds: string[]
  ) => Promise<void>;
  readRosterFile: (
    accessToken: string,
    fileId: string
  ) => Promise<{ content: RosterFileContent; driveVersion: string }>;
  writeRosterFile: (
    accessToken: string,
    fileId: string,
    content: RosterFileContent
  ) => Promise<void>;
  getDriveVersion: (accessToken: string, fileId: string) => Promise<string>;
  reconcilePinIndex: (
    rosterRef: admin.firestore.DocumentReference,
    rosterData: admin.firestore.DocumentData,
    students: readonly SyncStudent[],
    enrolled: ReadonlySet<string>
  ) => Promise<void>;
  /** Fills `retired_pins` for a roster the sync leaves unchanged (rosters re-rolled before that list existed). */
  recordRetiredPins?: (
    rosterRef: admin.firestore.DocumentReference,
    rosterData: admin.firestore.DocumentData,
    students: readonly SyncStudent[]
  ) => Promise<void>;
  now: () => number;
}

export interface SyncSummary {
  scanned: number;
  synced: number;
  unchanged: number;
  added: number;
  removed: number;
  skippedNoGrant: number;
  skippedNoFile: number;
  skippedTruncated: number;
  skippedNotTeacher: number;
  /** Owner's district has its own ClassLink, but it is switched off or its keys can't be read. */
  skippedNoCredentials: number;
  blocked: Record<ReconcileBlock, number>;
  conflicts: number;
  errors: number;
  budgetExhausted: boolean;
  /** True when the run stopped before the end of the list and saved a cursor for the next night. */
  resumePending: boolean;
}

const emptySummary = (): SyncSummary => ({
  scanned: 0,
  synced: 0,
  unchanged: 0,
  added: 0,
  removed: 0,
  skippedNoGrant: 0,
  skippedNoFile: 0,
  skippedTruncated: 0,
  skippedNotTeacher: 0,
  skippedNoCredentials: 0,
  blocked: { 'empty-upstream': 0, 'mass-removal': 0 },
  conflicts: 0,
  errors: 0,
  budgetExhausted: false,
  resumePending: false,
});

/**
 * Swap in the reconciled students and drop group memberships and standing
 * overrides pointing at students who are gone. Mirrors
 * `pruneRosterFileContent` in `hooks/useRosters.ts`, whose own comment names a
 * ClassLink re-sync as the case it exists for — dangling ids silently shrink
 * select-all targeting.
 */
export function pruneRosterContent(
  content: RosterFileContent,
  students: SyncStudent[]
): RosterFileContent {
  const validIds = new Set(students.map((s) => s.id));
  const defaultOverridesByStudentId: Record<string, unknown> = {};
  for (const [studentId, override] of Object.entries(
    content.defaultOverridesByStudentId ?? {}
  )) {
    if (validIds.has(studentId)) {
      defaultOverridesByStudentId[studentId] = override;
    }
  }
  return {
    ...content,
    students,
    groups: (content.groups ?? []).map((g) => ({
      ...g,
      studentIds: g.studentIds.filter((id) => validIds.has(id)),
    })),
    defaultOverridesByStudentId,
  };
}

/** True when the thrown error is the OAuth layer saying "teacher must re-consent". */
function isNeedsConsent(err: unknown): boolean {
  const details = (err as { details?: { reason?: string } } | null)?.details;
  return details?.reason === 'needs-consent';
}

export async function readSyncSettings(
  db: admin.firestore.Firestore
): Promise<SyncSettings> {
  const snap = await db.doc(SYNC_SETTINGS_PATH).get();
  const data = snap.data();
  return {
    enabled: data?.enabled !== false,
    // Dry run only on request; the >50% removal block guards a bad upstream.
    dryRun: data?.dryRun === true,
  };
}

/** True when `a` sorts before `b` in the sweep order (class id, then path). */
function cursorBefore(a: SyncCursor, b: SyncCursor): boolean {
  if (a.classId !== b.classId) return a.classId < b.classId;
  return a.path < b.path;
}

async function readSyncCursor(
  ref: admin.firestore.DocumentReference
): Promise<SyncCursor | null> {
  const c: unknown = (await ref.get()).data()?.cursor;
  if (!c || typeof c !== 'object') return null;
  const { classId, path } = c as Record<string, unknown>;
  if (typeof classId !== 'string' || typeof path !== 'string') return null;
  const segments = path.split('/');
  if (segments.length % 2 !== 0 || segments.some((x) => !x)) return null;
  return { classId, path };
}

async function writeSyncCursor(
  ref: admin.firestore.DocumentReference,
  cursor: SyncCursor | null
): Promise<void> {
  try {
    await ref.set(
      { cursor: cursor ?? admin.firestore.FieldValue.delete() },
      { merge: true }
    );
  } catch (err) {
    // A lost cursor only means the next run starts from the top.
    console.error(
      '[classlinkRosterSync] could not save resume cursor:',
      safeErr(err)
    );
  }
}

/**
 * Core sweep. Takes its I/O as `deps` so the whole decision surface — which
 * rosters sync, what blocks, what gets written — is unit-testable without
 * Drive, OneRoster, or the OAuth layer.
 */
export async function runClassLinkRosterSync(
  db: admin.firestore.Firestore,
  deps: ClassLinkSyncDeps,
  settings: SyncSettings
): Promise<SyncSummary> {
  const summary = emptySummary();
  if (!settings.enabled) return summary;

  const startedAt = deps.now();
  // uid -> token, or null once we know this teacher has no grant. Keeps a
  // 40-roster teacher from costing 40 identical refresh attempts.
  const tokenCache = new Map<string, string | null>();
  // uid -> classes ClassLink says they teach (null: not a verified teacher); outages are not cached.
  const taughtCache = new Map<string, ReadonlySet<string> | null>();

  const settingsRef = db.doc(SYNC_SETTINGS_PATH);
  // Dry runs write nothing, so they neither use nor move the cursor.
  const saved = settings.dryRun ? null : await readSyncCursor(settingsRef);
  let lastDone: SyncCursor | null = null;
  // Only rosters ClassLink confirms count toward the per-run cap, so client-seeded docs can't use it up.
  let charged = 0;

  // Walks rosters after `from` until the end of the list, `stopAt`, or a run limit.
  const runPass = async (
    from: SyncCursor | null,
    stopAt: SyncCursor | null
  ): Promise<'end' | 'stopAt' | 'limit'> => {
    let after = from;
    while (charged < MAX_ROSTERS_PER_RUN) {
      if (deps.now() - startedAt > RUN_BUDGET_MS) {
        summary.budgetExhausted = true;
        return 'limit';
      }

      // A range filter matches only strings, so a non-string or empty id can never become the cursor.
      let query = db
        .collectionGroup('rosters')
        .where('classlinkClassId', '>', '')
        .orderBy('classlinkClassId')
        .orderBy(admin.firestore.FieldPath.documentId())
        .limit(ROSTER_PAGE_SIZE);
      if (after) query = query.startAfter(after.classId, db.doc(after.path));

      const page = await query.get();
      if (page.empty) return 'end';

      const pageStart = after;
      for (const rosterSnap of page.docs) {
        const classId: unknown = rosterSnap.data().classlinkClassId;
        if (typeof classId !== 'string') continue;
        const here = { classId, path: rosterSnap.ref.path };
        if (stopAt && !cursorBefore(here, stopAt)) return 'stopAt';
        if (deps.now() - startedAt > RUN_BUDGET_MS) {
          summary.budgetExhausted = true;
          return 'limit';
        }
        if (charged >= MAX_ROSTERS_PER_RUN) return 'limit';
        summary.scanned += 1;
        try {
          const confirmed = await syncOneRoster(
            rosterSnap,
            deps,
            settings,
            summary,
            tokenCache,
            taughtCache
          );
          if (confirmed) charged += 1;
        } catch (err) {
          charged += 1;
          summary.errors += 1;
          console.error(
            `[classlinkRosterSync] roster ${rosterSnap.ref.path} failed:`,
            safeErr(err)
          );
        }
        lastDone = here;
        after = here;
      }

      if (page.size < ROSTER_PAGE_SIZE || after === pageStart) return 'end';
    }
    return 'limit';
  };

  let complete: boolean;
  const first = await runPass(saved, null);
  if (first === 'end') {
    // A resumed run that hits the end wraps to the top and stops where last night stopped.
    complete = saved ? (await runPass(null, saved)) !== 'limit' : true;
  } else {
    complete = false;
  }

  if (!settings.dryRun && (saved || lastDone)) {
    const next = complete ? null : (lastDone ?? saved);
    summary.resumePending = next !== null;
    await writeSyncCursor(settingsRef, next);
  }

  return summary;
}

/** Syncs one roster; true once ClassLink has confirmed its owner teaches the class. */
async function syncOneRoster(
  rosterSnap: admin.firestore.QueryDocumentSnapshot,
  deps: ClassLinkSyncDeps,
  settings: SyncSettings,
  summary: SyncSummary,
  tokenCache: Map<string, string | null>,
  taughtCache: Map<string, ReadonlySet<string> | null>
): Promise<boolean> {
  const data = rosterSnap.data();
  // `DocumentData` values are `any`; keep them opaque until the guards below.
  const classId: unknown = data.classlinkClassId;
  const driveFileId: unknown = data.driveFileId;
  if (typeof classId !== 'string' || !classId) return false;

  // `users/{uid}/rosters/{rosterId}` — the grandparent doc is the owner.
  const uid = rosterSnap.ref.parent.parent?.id;
  if (!uid) return false;

  if (typeof driveFileId !== 'string' || !driveFileId) {
    // Roster was never written to Drive (Drive was down at import time).
    // There are no student names to reconcile against.
    summary.skippedNoFile += 1;
    return false;
  }

  // The roster doc is client-written, so ClassLink must confirm its owner teaches the class before any fetch.
  let taught = taughtCache.get(uid);
  if (taught === undefined) {
    try {
      taught = await deps.getTaughtClassIds(uid);
    } catch (err) {
      // Never another district's keys, and never a pin_index wipe: touch nothing.
      if (!isClassLinkSourceUnavailable(err)) throw err;
      summary.skippedNoCredentials += 1;
      console.warn(
        `[classlinkRosterSync] ${rosterSnap.ref.path}: ${err.message}; skipping`
      );
      return false;
    }
    taughtCache.set(uid, taught);
  }
  if (!taught?.has(classId)) {
    summary.skippedNotTeacher += 1;
    // Sidecar only: no ClassLink fetch, Drive write or roster-doc update.
    if (!settings.dryRun) {
      await deps.reconcilePinIndex(rosterSnap.ref, data, [], new Set());
    }
    console.warn(
      `[classlinkRosterSync] ${rosterSnap.ref.path}: ClassLink did not confirm the owner teaches this class; skipping`
    );
    return false;
  }

  let token = tokenCache.get(uid);
  if (token === undefined) {
    try {
      token = await deps.getAccessToken(uid);
    } catch (err) {
      if (!isNeedsConsent(err)) throw err;
      token = null;
    }
    tokenCache.set(uid, token);
  }
  if (token === null) {
    summary.skippedNoGrant += 1;
    return true;
  }

  const upstream = await deps.fetchClassStudents(classId, uid);
  if (!upstream.complete) {
    summary.skippedTruncated += 1;
    console.warn(
      `[classlinkRosterSync] ${rosterSnap.ref.path}: upstream list may be truncated; skipping`
    );
    return true;
  }

  if (!settings.dryRun && deps.recordClassMembers) {
    const ids = upstream.students
      .map((u) => u.sourcedId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    try {
      await deps.recordClassMembers(uid, classId, ids);
    } catch (err) {
      console.warn(
        `[classlinkRosterSync] ${rosterSnap.ref.path}: class members not recorded:`,
        safeErr(err)
      );
    }
  }

  const { content, driveVersion } = await deps.readRosterFile(
    token,
    driveFileId
  );

  const result = reconcileClassLinkStudents(
    content.students,
    upstream.students
  );
  if (result.blocked) {
    summary.blocked[result.blocked] += 1;
    console.warn(
      `[classlinkRosterSync] ${rosterSnap.ref.path} blocked: ${result.blocked}`
    );
    const prior: unknown = data.classlinkSyncBlocked;
    const sameReason =
      !!prior &&
      typeof prior === 'object' &&
      (prior as { reason?: unknown }).reason === result.blocked;
    if (!settings.dryRun && !sameReason) {
      await rosterSnap.ref.update({
        classlinkSyncBlocked: { reason: result.blocked, at: deps.now() },
      });
    }
    return true;
  }

  const clearBlocked = data.classlinkSyncBlocked
    ? { classlinkSyncBlocked: admin.firestore.FieldValue.delete() }
    : {};

  // Gate on `changed`, not on added/removed: a by-name re-link stamps a stable
  // sourcedId that makes the NEXT sync survive a rename, and dropping it would
  // silently defeat that.
  if (!result.changed) {
    summary.unchanged += 1;
    if (!settings.dryRun) {
      await deps.recordRetiredPins?.(rosterSnap.ref, data, content.students);
    }
    if (!settings.dryRun && data.classlinkSyncBlocked) {
      await rosterSnap.ref.update(clearBlocked);
    }
    return true;
  }

  summary.added += result.added.length;
  summary.removed += result.removed.length;

  if (settings.dryRun) {
    console.log(
      `[classlinkRosterSync] DRY RUN ${rosterSnap.ref.path}: +${result.added.length} -${result.removed.length}`
    );
    return true;
  }

  // Drive has no If-Match on a media upload, so re-read the file version
  // immediately before writing. A teacher who saved this roster while we were
  // merging would otherwise be silently overwritten; we yield to them and
  // pick the roster up on the next run.
  const currentVersion = await deps.getDriveVersion(token, driveFileId);
  if (currentVersion !== driveVersion) {
    summary.conflicts += 1;
    console.warn(
      `[classlinkRosterSync] ${rosterSnap.ref.path} changed mid-sync; skipping`
    );
    return true;
  }

  // Sidecar before Drive and the stamp: a removed student keeping their pin_index
  // entry would still pass the PIN→SSO gate, and a failure here must leave the
  // roster changed so the next run retries it.
  const enrolled = new Set(
    upstream.students
      .map((u) => u.sourcedId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
  );
  await deps.reconcilePinIndex(rosterSnap.ref, data, result.students, enrolled);

  const describe = (c: { firstName: string; lastName: string }): string =>
    `${c.firstName} ${c.lastName}`.trim();

  await deps.writeRosterFile(token, driveFileId, {
    ...pruneRosterContent(content, result.students),
    lastSync: {
      at: deps.now(),
      added: result.added.map(describe),
      removed: result.removed.map(describe),
    },
  });

  await rosterSnap.ref.update({
    ...clearBlocked,
    studentCount: result.students.length,
    classlinkSyncedAt: deps.now(),
    // Counts only — names stay in Drive. See the PII note in the file header.
    classlinkSyncSummary: {
      at: deps.now(),
      addedCount: result.added.length,
      removedCount: result.removed.length,
    },
  });
  summary.synced += 1;
  return true;
}

// ─── Live dependency wiring ───────────────────────────────────────────────────

async function driveGetVersion(
  accessToken: string,
  fileId: string
): Promise<string> {
  const res = await axios.get<{ version?: string }>(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
    {
      params: { fields: 'version' },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: API_TIMEOUT_MS,
    }
  );
  return res.data.version ?? '';
}

/**
 * Read the roster's Drive JSON. Accepts both the v2 envelope and the legacy
 * bare `Student[]`, matching `parseRosterFileBody` in `hooks/useRosters.ts`.
 */
export function parseRosterFileBody(parsed: unknown): RosterFileContent {
  if (Array.isArray(parsed)) return { students: parsed as SyncStudent[] };
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.students)) {
      return {
        students: obj.students as SyncStudent[],
        ...(Array.isArray(obj.groups)
          ? { groups: obj.groups as RosterFileContent['groups'] }
          : {}),
        ...(obj.defaultOverridesByStudentId &&
        typeof obj.defaultOverridesByStudentId === 'object'
          ? {
              defaultOverridesByStudentId:
                obj.defaultOverridesByStudentId as Record<string, unknown>,
            }
          : {}),
      };
    }
  }
  throw new Error('Roster Drive file is not a recognized roster payload');
}

/** pin_index entries for a roster's linked students (enrolled ones, when `enrolled` is given). */
function linkedEntries(
  rosterData: admin.firestore.DocumentData,
  students: readonly SyncStudent[],
  enrolled: ReadonlySet<string> | null
): CommitRosterPinIndexEntry[] {
  return students
    .filter(
      (s) =>
        s.classLinkSourcedId &&
        s.pin &&
        (!enrolled || enrolled.has(s.classLinkSourcedId))
    )
    .slice(0, PIN_INDEX_MAX_ENTRIES)
    .map((s) => ({
      period: String(rosterData.name ?? ''),
      pin: s.pin,
      classlinkSourcedId: s.classLinkSourcedId as string,
      ...(s.formerPins?.length ? { formerPins: s.formerPins } : {}),
    }));
}

function buildLiveDeps(db: admin.firestore.Firestore): ClassLinkSyncDeps {
  const hmacSecret = STUDENT_PSEUDONYM_HMAC_SECRET.value();
  // Orono's keys, and the keys for every district without its own ClassLink config.
  const defaultCreds = (): ClassLinkCreds => ({
    classlinkClientId: CLASSLINK_CLIENT_ID.value(),
    classlinkClientSecret: CLASSLINK_CLIENT_SECRET.value(),
    tenantUrl: CLASSLINK_TENANT_URL.value(),
  });
  const credsForEmail = liveClassLinkCredsResolver(db, defaultCreds);

  // uid -> verified owner email, or null when the owner is gone or unverified.
  const ownerEmails = new Map<string, Promise<string | null>>();
  const ownerEmail = (uid: string): Promise<string | null> => {
    let hit = ownerEmails.get(uid);
    if (!hit) {
      hit = admin
        .auth()
        .getUser(uid)
        .then(
          (owner) => (owner.email && owner.emailVerified ? owner.email : null),
          (err: unknown) => {
            // Only a missing owner is a verdict; a transient Auth error must not skip or wipe anything.
            if ((err as { code?: string })?.code === 'auth/user-not-found') {
              return null;
            }
            throw err;
          }
        );
      hit.catch(() => ownerEmails.delete(uid));
      ownerEmails.set(uid, hit);
    }
    return hit;
  };

  // The district whose ClassLink listed this roster's students, so their pseudonyms match that district's sign-ins.
  const ownerSourceOrgId = async (
    rosterRef: admin.firestore.DocumentReference
  ): Promise<string> => {
    const email = await ownerEmail(rosterRef.parent.parent?.id ?? '');
    if (!email) throw new Error('roster owner no longer verified');
    return (await credsForEmail(email)).sourceOrgId;
  };

  return {
    getAccessToken: async (uid) =>
      (
        await refreshGoogleAccessTokenForUid(uid, {
          scope: DRIVE_FILE_SCOPE,
        })
      ).accessToken,

    fetchClassStudents: async (classId, ownerUid) => {
      const email = await ownerEmail(ownerUid);
      // The taught check already passed for this owner, so this only guards a race.
      if (!email) throw new Error('roster owner no longer verified');
      const creds = await credsForEmail(email);
      const clientId = creds.classlinkClientId;
      const clientSecret = creds.classlinkClientSecret;
      const url = `${creds.tenantUrl.replace(/\/$/, '')}${ONEROSTER_BASE}/classes/${encodeURIComponent(
        classId
      )}/students`;
      const students: ClassLinkStudent[] = [];

      for (let page = 0; page < ONEROSTER_MAX_PAGES; page += 1) {
        // OneRoster signs the query string, so the same params must go to
        // both the signature and the request.
        const params = {
          limit: String(ONEROSTER_PAGE_LIMIT),
          offset: String(page * ONEROSTER_PAGE_LIMIT),
        };
        const headers = getOAuthHeaders(
          url,
          params,
          'GET',
          clientId,
          clientSecret
        );
        const res = await axios.get<{ users?: ClassLinkStudent[] }>(url, {
          params,
          headers,
          timeout: API_TIMEOUT_MS,
        });
        const batch = res.data.users ?? [];
        students.push(...batch);
        // A short page is the end of the list — the only positive proof we
        // have that nothing was withheld.
        if (batch.length < ONEROSTER_PAGE_LIMIT) {
          return { students, complete: true };
        }
      }

      // Still full pages at the cap: we cannot prove we saw the whole class,
      // so report it incomplete rather than removing against a partial list.
      return { students, complete: false };
    },

    readRosterFile: async (accessToken, fileId) => {
      // Version BEFORE content, never in parallel. A teacher saving between
      // the two must make the pre-write check fail: reading the version second
      // would record their new version against our stale content, and the
      // check would then wave the overwrite through.
      const driveVersion = await driveGetVersion(accessToken, fileId);
      const body = await axios.get<unknown>(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}`,
        {
          params: { alt: 'media' },
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: API_TIMEOUT_MS,
        }
      );
      return { content: parseRosterFileBody(body.data), driveVersion };
    },

    writeRosterFile: async (accessToken, fileId, content) => {
      await assertDevDriveWritable(accessToken, fileId);
      await axios.patch(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}`,
        JSON.stringify({ version: 2, ...content }),
        {
          params: { uploadType: 'media' },
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          timeout: API_TIMEOUT_MS,
        }
      );
    },

    getDriveVersion: driveGetVersion,

    getTaughtClassIds: async (ownerUid) => {
      const email = await ownerEmail(ownerUid);
      if (!email) return null;
      return loadTeacherClassIds(email, await credsForEmail(email));
    },

    reconcilePinIndex: async (rosterRef, rosterData, students, enrolled) => {
      const entries = linkedEntries(rosterData, students, enrolled);
      await reconcileRosterPinIndex(
        db,
        rosterRef,
        rosterData,
        entries,
        hmacSecret,
        entries.length > 0
          ? await ownerSourceOrgId(rosterRef)
          : DEFAULT_CLASSLINK_ORG_ID
      );
      // All linked students (not just enrolled); an empty (owner unconfirmed) or capped list never prunes a retired PIN.
      const all = linkedEntries(rosterData, students, null);
      await recordRetiredPins(
        db,
        rosterRef,
        all,
        Date.now(),
        all.length > 0 && all.length < PIN_INDEX_MAX_ENTRIES
      );
    },

    recordRetiredPins: async (rosterRef, rosterData, students) => {
      const entries = linkedEntries(rosterData, students, null);
      if (entries.some((e) => e.formerPins)) {
        await recordRetiredPins(
          db,
          rosterRef,
          entries,
          Date.now(),
          entries.length < PIN_INDEX_MAX_ENTRIES
        );
      }
    },

    recordClassMembers: (teacherUid, classId, sourcedIds) =>
      recordClassMembers(db, teacherUid, classId, sourcedIds, Date.now()),

    now: () => Date.now(),
  };
}

export const classlinkRosterSync = onSchedule(
  {
    // 02:30 America/Chicago — after the SIS's own overnight load and well
    // clear of first period.
    schedule: '30 2 * * *',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: [
      CLASSLINK_CLIENT_ID,
      CLASSLINK_CLIENT_SECRET,
      CLASSLINK_TENANT_URL,
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
      STUDENT_PSEUDONYM_HMAC_SECRET,
    ],
  },
  async () => {
    const db = admin.firestore();
    const settings = await readSyncSettings(db);
    if (!settings.enabled) {
      console.log('[classlinkRosterSync] turned off on the Previews tab.');
      return;
    }

    const summary = await runClassLinkRosterSync(
      db,
      buildLiveDeps(db),
      settings
    );
    console.log(
      `[classlinkRosterSync] ${settings.dryRun ? 'DRY RUN ' : ''}` +
        `scanned=${summary.scanned} synced=${summary.synced} ` +
        `unchanged=${summary.unchanged} +${summary.added}/-${summary.removed} ` +
        `noGrant=${summary.skippedNoGrant} noFile=${summary.skippedNoFile} ` +
        `truncated=${summary.skippedTruncated} ` +
        `notTeacher=${summary.skippedNotTeacher} ` +
        `noCredentials=${summary.skippedNoCredentials} ` +
        `blocked=${JSON.stringify(summary.blocked)} ` +
        `conflicts=${summary.conflicts} errors=${summary.errors} ` +
        `budgetExhausted=${summary.budgetExhausted} ` +
        `resumePending=${summary.resumePending}`
    );
  }
);
