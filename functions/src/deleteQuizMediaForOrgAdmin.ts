import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import {
  computeHasStuckArchive,
  deleteQuizArchiveDriveFile,
  isArtifactStoragePathOwned,
  isArtifactStoragePathValid,
  hasPaperPageStoragePrefix,
  paperPageInScanSeats,
  parsePaperPageArtifactId,
  QUIZ_MEDIA_ARCHIVE_SECRETS,
  STUCK_ARCHIVE_AGE_MS,
} from './quizMediaArchive';
import { PAPER_PAGE_SCANS, paperPageStoragePath } from './paperWrittenTypes';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  isRevokedMemberStatus,
  isSiteSuperAdmin,
  OPERATOR_ORG_ID,
} from './authz';
import './functionsInit';
import { withQuizSessionContent } from './quizSessionContent';
import {
  isEmailOnDomains,
  loadExclusiveOrgDomains,
} from './orgDomainOwnership';
import { assertViewAsAllowed } from './viewAsGuard';
import { safeErr } from './safeLog';
import { isSafeArtifactMapKey } from './pendingTakes';

type Firestore = admin.firestore.Firestore;

export const MEDIA_ADMIN_ROLE_IDS: readonly string[] = [
  'super_admin',
  'domain_admin',
];

export const MAX_SESSIONS_SCANNED = 400;
export const MAX_RESPONSES_SCANNED = 4000;
export const MAX_ROWS_RETURNED = 500;
export const KEPT_PAGES_QUESTION_ID = '__kept-scan-pages__';
const KEPT_PAGES_LABEL = 'Scanned pages (paper)';
const TEACHER_CHUNK = 10;
export const MAX_DELETE_TARGETS = 100;

export interface MediaFileRow {
  artifactId: string;
  kind: string;
  part?: string;
  archiveStatus: string;
  driveFileId?: string;
  hasStorageObject: boolean;
}

export interface MediaTakeRow {
  artifactId: string;
  takeIndex: number;
  kind: string;
  archiveStatus: string;
  driveFileId?: string;
  archivedAt?: number;
  deletedAt?: number;
  archiveError?: string;
  hasStorageObject: boolean;
  files: MediaFileRow[];
}

export interface MediaResponseRow {
  sessionId: string;
  responseKey: string;
  questionId: string;
  questionText?: string;
  quizTitle: string;
  teacherUid: string;
  teacherEmail: string;
  studentLabel: string;
  takes: MediaTakeRow[];
  lastActivityAt: number;
}

export interface ListMediaRequest {
  orgId: string;
  teacherUid?: string;
  afterMs?: number;
  beforeMs?: number;
}

export interface ListMediaResponse {
  rows: MediaResponseRow[];
  teachers: Array<{ uid: string; email: string }>;
  truncated: boolean;
}

export interface DeleteTarget {
  sessionId: string;
  responseKey: string;
  questionId: string;
}

export interface DeleteItemResult {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
  status: 'deleted' | 'already-deleted' | 'failed' | 'skipped';
  error?: string;
}

export interface DeleteMediaRequest {
  orgId: string;
  targets: DeleteTarget[];
}

export interface DeleteMediaResponse {
  results: DeleteItemResult[];
}

export interface OrgMediaDeps {
  db: Firestore;
  getAccessToken: (teacherUid: string) => Promise<string>;
  deleteDriveFile: (accessToken: string, fileId: string) => Promise<void>;
  deleteStorageObject: (storagePath: string) => Promise<void>;
  now: () => number;
  deleteNormingAudio?: (
    sessionId: string,
    responseKey: string,
    questionId: string
  ) => Promise<void>;
}

interface StoredArtifact {
  id?: unknown;
  kind?: unknown;
  part?: unknown;
  slot?: unknown;
  storagePath?: unknown;
}

interface StoredAnswer {
  questionId?: unknown;
  takeIndex?: unknown;
  artifacts?: unknown;
}

export interface QuestionArtifact {
  id: string;
  kind: string;
  storagePath: string;
  takeKey: string;
  takeIndex: number;
  part?: string;
  unmatched?: boolean;
}

type ArchiveEntry = {
  claimedStoragePath?: unknown;
  archiveStatus?: unknown;
  driveFileId?: unknown;
  archivedAt?: unknown;
  deletedAt?: unknown;
  deletedBy?: unknown;
  archiveError?: unknown;
  archiveStartedAt?: unknown;
  lastAttemptAt?: unknown;
  deleteAttemptedAt?: unknown;
  orphanedDriveFileId?: unknown;
  storageCleanupPending?: unknown;
};

const asString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const readArchiveMap = (
  data: Record<string, unknown> | undefined
): Record<string, ArchiveEntry> => ({
  ...((data?.artifactArchive ?? {}) as Record<string, ArchiveEntry>),
});

export function collectQuestionArtifacts(
  answers: unknown,
  questionId: string
): QuestionArtifact[] {
  if (!Array.isArray(answers)) return [];
  const out: QuestionArtifact[] = [];
  (answers as StoredAnswer[]).forEach((raw, answerIndex) => {
    if (raw?.questionId !== questionId) return;
    const artifacts = Array.isArray(raw.artifacts)
      ? (raw.artifacts as StoredArtifact[])
      : [];
    const takeIndex = asNumber(raw.takeIndex) ?? 0;
    for (const artifact of artifacts) {
      const id = asString(artifact?.id);
      if (!isSafeArtifactMapKey(id) || out.some((a) => a.id === id)) continue;
      if (artifact?.kind === 'text') continue;
      const part = asString(artifact?.part);
      out.push({
        id,
        kind: asString(artifact?.kind) || 'audio',
        storagePath: asString(artifact?.storagePath),
        takeKey: `${answerIndex}:${asString(artifact?.slot) || 'primary'}`,
        takeIndex,
        ...(part ? { part } : {}),
      });
    }
  });
  return out;
}

export interface KeptPageProof {
  proven: ReadonlySet<string>;
  unreadable: ReadonlySet<string>;
}

export const NO_KEPT_PAGE_PROOF: KeptPageProof = {
  proven: new Set(),
  unreadable: new Set(),
};

export function collectKeptPageArtifacts(
  data: Record<string, unknown>,
  proof: KeptPageProof
): QuestionArtifact[] {
  const out: QuestionArtifact[] = [];
  const add = (id: string, storagePath: string, unmatched = false) => {
    const parsed = parsePaperPageArtifactId(id);
    if (!parsed || out.some((a) => a.id === id)) return;
    out.push({
      id,
      kind: 'paper-page',
      storagePath,
      takeKey: id,
      takeIndex: parsed.page,
      ...(unmatched ? { unmatched } : {}),
    });
  };
  const pages = Array.isArray(data.paperPages)
    ? (data.paperPages as StoredArtifact[])
    : [];
  const unproven = new Set<string>();
  for (const page of pages) {
    const id = asString(page?.id);
    if (page?.kind !== 'paper-page') continue;
    if (proof.proven.has(id)) add(id, asString(page.storagePath));
    else unproven.add(id);
  }
  for (const [id, entry] of Object.entries(readArchiveMap(data))) {
    if (proof.unreadable.has(id)) continue;
    if (!unproven.has(id)) add(id, '');
    else if (asString(entry?.driveFileId)) add(id, '', true);
  }
  return out;
}

export function collectTargetArtifacts(
  data: Record<string, unknown>,
  questionId: string,
  proof: KeptPageProof
): QuestionArtifact[] {
  return questionId === KEPT_PAGES_QUESTION_ID
    ? collectKeptPageArtifacts(data, proof)
    : collectQuestionArtifacts(data.answers, questionId);
}

const TAKE_STATUS_PRECEDENCE = [
  'delete-failed',
  'deleting',
  'failed',
  'lost',
  'syncing',
  'archived',
  'deleted',
];

const ARCHIVED_RANK = TAKE_STATUS_PRECEDENCE.indexOf('archived');

const takeStatusRank = (status: string): number => {
  const rank = TAKE_STATUS_PRECEDENCE.indexOf(status);
  return rank === -1 ? ARCHIVED_RANK - 0.5 : rank;
};

export function aggregateTakeStatus(statuses: readonly string[]): string {
  if (statuses.length === 0) return 'syncing';
  return statuses.reduce((worst, s) =>
    takeStatusRank(s) < takeStatusRank(worst) ? s : worst
  );
}

export function buildTakeRow(
  takeIndex: number,
  files: readonly MediaFileRow[],
  stamps: ReadonlyArray<{
    archivedAt?: number;
    deletedAt?: number;
    archiveError?: string;
  }>
): MediaTakeRow {
  const live = files.filter((f) => f.archiveStatus !== 'deleted');
  const driveFileId = live.find((f) => f.driveFileId)?.driveFileId;
  const archivedAt = Math.max(0, ...stamps.map((s) => s.archivedAt ?? 0));
  const deletedAt = Math.max(0, ...stamps.map((s) => s.deletedAt ?? 0));
  const archiveError = stamps.find((s) => s.archiveError)?.archiveError;
  return {
    artifactId: files[0].artifactId,
    takeIndex,
    kind: files.some((f) => f.kind === 'whiteboard')
      ? 'whiteboard'
      : files[0].kind,
    archiveStatus: aggregateTakeStatus(files.map((f) => f.archiveStatus)),
    ...(driveFileId ? { driveFileId } : {}),
    ...(archivedAt > 0 ? { archivedAt } : {}),
    ...(deletedAt > 0 ? { deletedAt } : {}),
    ...(archiveError ? { archiveError } : {}),
    hasStorageObject: live.some((f) => f.hasStorageObject),
    files: [...files],
  };
}

export const MAX_QUESTION_TEXT_CHARS = 80;

export function truncateQuestionText(raw: unknown): string {
  const text = asString(raw).replace(/\s+/g, ' ').trim();
  if (text.length <= MAX_QUESTION_TEXT_CHARS) return text;
  const cut = text.slice(0, MAX_QUESTION_TEXT_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  const kept =
    lastSpace > MAX_QUESTION_TEXT_CHARS / 2 ? cut.slice(0, lastSpace) : cut;
  return `${kept.trimEnd()}\u2026`;
}

export function buildQuestionTextMap(
  publicQuestions: unknown
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(publicQuestions)) return map;
  for (const raw of publicQuestions) {
    const id = asString((raw as { id?: unknown })?.id);
    if (!id) continue;
    const text = truncateQuestionText((raw as { text?: unknown })?.text);
    if (text) map[id] = text;
  }
  return map;
}

export function buildStudentLabel(pin: unknown, studentUid: unknown): string {
  const pinValue = asString(pin);
  if (pinValue) return `Pin ${pinValue}`;
  const uid = asString(studentUid);
  return uid ? `Student ${uid.slice(0, 8)}` : 'Unidentified student';
}

export function latestActivityAt(takes: readonly MediaTakeRow[]): number {
  let latest = 0;
  for (const take of takes) {
    latest = Math.max(latest, take.deletedAt ?? 0, take.archivedAt ?? 0);
  }
  return latest;
}

export function matchesDateWindow(
  lastActivityAt: number,
  afterMs: number | undefined,
  beforeMs: number | undefined
): boolean {
  if (
    typeof afterMs === 'number' &&
    lastActivityAt > 0 &&
    lastActivityAt < afterMs
  ) {
    return false;
  }
  if (typeof beforeMs === 'number' && lastActivityAt > beforeMs) return false;
  return true;
}

export function chunkList<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

const UNREADABLE_SCAN = Symbol('unreadable scan record');

export const MAX_KEPT_PAGE_ROWS_CHECKED = 100;
export const MAX_KEPT_PAGE_SCANS_CHECKED = 10;
export const MAX_UNPROVEN_SCANS_PER_RESPONSE = 2;
export const MAX_SCAN_READS_PER_CALL = 2000;

export async function provenKeptPageIds(
  db: Firestore,
  input: { teacherUid: string; sessionId: string; responseKey: string },
  data: Record<string, unknown>,
  seatsCache: Map<string, Promise<unknown>>
): Promise<KeptPageProof> {
  const proven = new Set<string>();
  const unreadable = new Set<string>();
  if (!Array.isArray(data.paperPages) || !input.teacherUid)
    return { proven, unreadable };
  const scans = new Set<string>();
  const unprovenScans = new Set<string>();
  for (const raw of (data.paperPages as StoredArtifact[]).slice(
    0,
    MAX_KEPT_PAGE_ROWS_CHECKED
  )) {
    const id = asString(raw?.id);
    const storagePath = asString(raw?.storagePath);
    const parsed = parsePaperPageArtifactId(id);
    if (
      raw?.kind !== 'paper-page' ||
      !parsed ||
      !hasPaperPageStoragePrefix(storagePath, input.teacherUid)
    )
      continue;
    if (!scans.has(parsed.scanId)) {
      if (scans.size >= MAX_KEPT_PAGE_SCANS_CHECKED) continue;
      scans.add(parsed.scanId);
    }
    const key = `${input.teacherUid}/${parsed.scanId}`;
    let seats = seatsCache.get(key);
    if (!seats && seatsCache.size >= MAX_SCAN_READS_PER_CALL) {
      unreadable.add(id);
      continue;
    }
    if (!seats) {
      seats = db
        .collection('users')
        .doc(input.teacherUid)
        .collection(PAPER_PAGE_SCANS)
        .doc(parsed.scanId)
        .get()
        .then(
          (snap): unknown => snap.data()?.seats,
          (err: unknown) => {
            console.error(
              '[deleteQuizMediaForOrgAdmin] scan record read failed',
              safeErr(err)
            );
            return UNREADABLE_SCAN;
          }
        );
      seatsCache.set(key, seats);
    }
    const resolved = await seats;
    if (resolved === UNREADABLE_SCAN) unreadable.add(id);
    else if (paperPageInScanSeats(resolved, { ...input, storagePath }, parsed))
      proven.add(id);
    else {
      unprovenScans.add(parsed.scanId);
      if (unprovenScans.size >= MAX_UNPROVEN_SCANS_PER_RESPONSE) break;
    }
  }
  return { proven, unreadable };
}

const UNMATCHED_STATUS = 'unmatched';
const SCAN_UNREADABLE_MESSAGE =
  'This page was kept. Its scan record could not be read. Try again later.';

function listedStatus(
  artifact: QuestionArtifact,
  entry: ArchiveEntry | undefined
): string {
  const status = asString(entry?.archiveStatus) || 'syncing';
  return artifact.unmatched && (status === 'archived' || status === 'syncing')
    ? UNMATCHED_STATUS
    : status;
}

export function buildRowsForResponse(
  input: {
    sessionId: string;
    responseKey: string;
    quizTitle: string;
    teacherUid: string;
    teacherEmail: string;
    questionTextById?: Record<string, string>;
    keptPages: KeptPageProof;
  },
  data: Record<string, unknown>
): MediaResponseRow[] {
  const archive = readArchiveMap(data);
  const answers = Array.isArray(data.answers)
    ? (data.answers as StoredAnswer[])
    : [];
  const studentLabel = buildStudentLabel(data.pin, data.studentUid);
  const questionIds: string[] = [];
  for (const answer of answers) {
    const questionId = asString(answer?.questionId);
    if (questionId && !questionIds.includes(questionId)) {
      questionIds.push(questionId);
    }
  }

  const rows: MediaResponseRow[] = [];
  for (const questionId of [...questionIds, KEPT_PAGES_QUESTION_ID]) {
    const artifacts = collectTargetArtifacts(data, questionId, input.keptPages);
    const grouped = new Map<
      string,
      {
        takeIndex: number;
        files: MediaFileRow[];
        stamps: Array<{
          archivedAt?: number;
          deletedAt?: number;
          archiveError?: string;
        }>;
      }
    >();
    for (const artifact of artifacts) {
      const entry = archive[artifact.id];
      const hasStorageObject = artifact.storagePath.length > 0;
      if (!entry && !hasStorageObject) continue;
      const group = grouped.get(artifact.takeKey) ?? {
        takeIndex: artifact.takeIndex,
        files: [],
        stamps: [],
      };
      grouped.set(artifact.takeKey, group);
      group.files.push({
        artifactId: artifact.id,
        kind: artifact.kind,
        ...(artifact.part ? { part: artifact.part } : {}),
        archiveStatus: listedStatus(artifact, entry),
        ...(asString(entry?.driveFileId)
          ? { driveFileId: asString(entry?.driveFileId) }
          : {}),
        hasStorageObject,
      });
      group.stamps.push({
        archivedAt: asNumber(entry?.archivedAt),
        deletedAt: asNumber(entry?.deletedAt),
        archiveError: asString(entry?.archiveError) || undefined,
      });
    }
    const takes = [...grouped.values()].map((g) =>
      buildTakeRow(g.takeIndex, g.files, g.stamps)
    );
    if (takes.length === 0) continue;
    const questionText =
      questionId === KEPT_PAGES_QUESTION_ID
        ? KEPT_PAGES_LABEL
        : input.questionTextById?.[questionId];
    rows.push({
      sessionId: input.sessionId,
      responseKey: input.responseKey,
      questionId,
      ...(questionText ? { questionText } : {}),
      quizTitle: input.quizTitle,
      teacherUid: input.teacherUid,
      teacherEmail: input.teacherEmail,
      studentLabel,
      takes,
      lastActivityAt: latestActivityAt(takes),
    });
  }
  return rows;
}

export async function assertOrgMediaAdmin(
  db: Firestore,
  orgId: string,
  callerEmailLower: string
): Promise<void> {
  if (!orgId || !callerEmailLower) {
    throw new HttpsError(
      'permission-denied',
      'Not authorized for this organization.'
    );
  }
  if (await isSiteSuperAdmin(db, callerEmailLower)) return;
  if (orgId !== OPERATOR_ORG_ID) {
    throw new HttpsError(
      'permission-denied',
      'Not authorized for this organization.'
    );
  }
  const memberSnap = await db
    .doc(`organizations/${orgId}/members/${callerEmailLower}`)
    .get();
  if (!memberSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      'Caller is not a member of this organization.'
    );
  }
  const roleId = asString(memberSnap.get('roleId'));
  if (
    !MEDIA_ADMIN_ROLE_IDS.includes(roleId) ||
    isRevokedMemberStatus(memberSnap.get('status'))
  ) {
    throw new HttpsError(
      'permission-denied',
      'Caller is not an administrator for this organization.'
    );
  }
}

export async function loadOrgTeacherUids(
  db: Firestore,
  orgId: string
): Promise<Map<string, string>> {
  const [snap, domains] = await Promise.all([
    db.collection(`organizations/${orgId}/members`).get(),
    loadExclusiveOrgDomains(db, orgId),
  ]);
  const map = new Map<string, string>();
  for (const doc of snap.docs) {
    const uid = asString(doc.get('uid'));
    const email = asString(doc.get('email')) || doc.id;
    if (uid && isEmailOnDomains(email, domains)) map.set(uid, email);
  }
  return map;
}

export async function listOrgQuizMedia(
  input: ListMediaRequest,
  deps: Pick<OrgMediaDeps, 'db'>
): Promise<ListMediaResponse> {
  const { db } = deps;
  const teacherMap = await loadOrgTeacherUids(db, input.orgId);
  const teachers = [...teacherMap.entries()]
    .map(([uid, email]) => ({ uid, email }))
    .sort((a, b) => a.email.localeCompare(b.email));

  let uids = [...teacherMap.keys()];
  if (input.teacherUid) {
    uids = uids.filter((uid) => uid === input.teacherUid);
  }
  if (uids.length === 0) return { rows: [], teachers, truncated: false };

  const rows: MediaResponseRow[] = [];
  let sessionsScanned = 0;
  let responsesScanned = 0;
  let truncated = false;
  const scanSeats = new Map<string, Promise<unknown>>();

  scan: for (const chunk of chunkList(uids, TEACHER_CHUNK)) {
    if (sessionsScanned >= MAX_SESSIONS_SCANNED) {
      truncated = true;
      break;
    }
    const sessionRoom = MAX_SESSIONS_SCANNED - sessionsScanned;
    const sessions = await db
      .collection('quiz_sessions')
      .where('teacherUid', 'in', chunk)
      .limit(sessionRoom + 1)
      .get();
    if (sessions.docs.length > sessionRoom) truncated = true;
    for (const sessionDoc of sessions.docs.slice(0, sessionRoom)) {
      sessionsScanned++;
      if (responsesScanned >= MAX_RESPONSES_SCANNED) {
        truncated = true;
        break scan;
      }
      const session = await withQuizSessionContent(
        sessionDoc.ref,
        sessionDoc.data() ?? {}
      );
      const teacherUid = asString(session.teacherUid);
      const quizTitle = asString(session.quizTitle) || 'Untitled quiz';
      const questionTextById = buildQuestionTextMap(session.publicQuestions);
      const responseRoom = MAX_RESPONSES_SCANNED - responsesScanned;
      const responses = await sessionDoc.ref
        .collection('responses')
        .limit(responseRoom + 1)
        .get();
      if (responses.docs.length > responseRoom) truncated = true;
      for (const responseDoc of responses.docs.slice(0, responseRoom)) {
        responsesScanned++;
        const data = responseDoc.data() ?? {};
        const keptPages = await provenKeptPageIds(
          db,
          { teacherUid, sessionId: sessionDoc.id, responseKey: responseDoc.id },
          data,
          scanSeats
        );
        rows.push(
          ...buildRowsForResponse(
            {
              sessionId: sessionDoc.id,
              responseKey: responseDoc.id,
              quizTitle,
              teacherUid,
              teacherEmail: teacherMap.get(teacherUid) ?? '',
              questionTextById,
              keptPages,
            },
            data
          )
        );
      }
    }
  }

  const filtered = rows
    .filter((row) =>
      matchesDateWindow(row.lastActivityAt, input.afterMs, input.beforeMs)
    )
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  if (filtered.length > MAX_ROWS_RETURNED) truncated = true;
  return { rows: filtered.slice(0, MAX_ROWS_RETURNED), teachers, truncated };
}

type DeletionClaim =
  | { kind: 'already-deleted' }
  | { kind: 'in-flight' }
  | { kind: 'claimed'; driveFileId: string };

function isDeleteClaimStale(entry: ArchiveEntry, now: number): boolean {
  const stamp = Math.max(
    asNumber(entry.deleteAttemptedAt) ?? 0,
    asNumber(entry.deletedAt) ?? 0
  );
  return stamp === 0 || now - stamp >= STUCK_ARCHIVE_AGE_MS;
}

const STUCK_ARCHIVE_HOURS = Math.round(STUCK_ARCHIVE_AGE_MS / 3_600_000);

const IN_FLIGHT_MESSAGE = `A delete is already in progress for this take; retry in ${STUCK_ARCHIVE_HOURS}h if it does not finish.`;

const TAKE_FAILED_MESSAGE = "This take couldn't be deleted. Try again.";

const TARGET_FAILED_MESSAGE = "These takes couldn't be deleted. Try again.";

async function claimArtifactForDeletion(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  now: number,
  deletedBy: string,
  claimedStoragePath = ''
): Promise<DeletionClaim> {
  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const entry = archive[artifactId];
    if (entry?.archiveStatus === 'deleted') {
      return { kind: 'already-deleted' as const };
    }
    if (
      entry?.archiveStatus === 'deleting' &&
      !isDeleteClaimStale(entry, now)
    ) {
      return { kind: 'in-flight' as const };
    }
    const driveFileId =
      asString(entry?.driveFileId) || asString(entry?.orphanedDriveFileId);
    const deletedAt = asNumber(entry?.deletedAt) ?? now;
    const attributedTo = asString(entry?.deletedBy) || deletedBy;
    const claimed: ArchiveEntry = {
      ...(entry ?? {}),
      archiveStatus: 'deleting',
      ...(driveFileId ? { driveFileId } : {}),
      ...(claimedStoragePath ? { claimedStoragePath } : {}),
    };
    delete claimed.storageCleanupPending;
    delete claimed.orphanedDriveFileId;
    archive[artifactId] = claimed;
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            archiveStatus: 'deleting',
            deletedAt,
            deletedBy: attributedTo,
            deleteAttemptedAt: now,
            ...(driveFileId ? { driveFileId } : {}),
            ...(claimedStoragePath ? { claimedStoragePath } : {}),
            storageCleanupPending: admin.firestore.FieldValue.delete(),
            orphanedDriveFileId: admin.firestore.FieldValue.delete(),
            archiveError: admin.firestore.FieldValue.delete(),
            archiveStartedAt: admin.firestore.FieldValue.delete(),
            lastAttemptAt: admin.firestore.FieldValue.delete(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
    return { kind: 'claimed' as const, driveFileId };
  });
}

async function finalizeDeletedEntry(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const settled: ArchiveEntry = {
      ...(archive[artifactId] ?? {}),
      archiveStatus: 'deleted',
    };
    delete settled.storageCleanupPending;
    delete settled.orphanedDriveFileId;
    delete settled.claimedStoragePath;
    archive[artifactId] = settled;
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            archiveStatus: 'deleted',
            claimedStoragePath: admin.firestore.FieldValue.delete(),
            deleteAttemptedAt: admin.firestore.FieldValue.delete(),
            storageCleanupPending: admin.firestore.FieldValue.delete(),
            orphanedDriveFileId: admin.firestore.FieldValue.delete(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

async function clearDeleteResidue(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    const settled: ArchiveEntry = { ...(archive[artifactId] ?? {}) };
    delete settled.storageCleanupPending;
    delete settled.orphanedDriveFileId;
    archive[artifactId] = settled;
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            storageCleanupPending: admin.firestore.FieldValue.delete(),
            orphanedDriveFileId: admin.firestore.FieldValue.delete(),
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

async function writeDeleteFailedEntry(
  db: Firestore,
  responseRef: admin.firestore.DocumentReference,
  artifactId: string,
  message: string,
  attemptedAt: number
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const fresh = await tx.get(responseRef);
    const archive = readArchiveMap(fresh.data());
    archive[artifactId] = {
      ...(archive[artifactId] ?? {}),
      archiveStatus: 'delete-failed',
    };
    tx.set(
      responseRef,
      {
        artifactArchive: {
          [artifactId]: {
            archiveStatus: 'delete-failed',
            archiveError: message.slice(0, 180),
            deleteAttemptedAt: attemptedAt,
          },
        },
        hasStuckArchive: computeHasStuckArchive(archive),
      },
      { merge: true }
    );
  });
}

const DEAD_TOKEN_MESSAGE =
  "Teacher's Google account is disconnected; the file cannot be deleted remotely.";

type TokenResult = { token: string } | { error: string };

function createTokenResolver(
  deps: Pick<OrgMediaDeps, 'getAccessToken'>
): (teacherUid: string) => Promise<TokenResult> {
  const cache = new Map<string, TokenResult>();
  return async (teacherUid: string) => {
    const cached = cache.get(teacherUid);
    if (cached) return cached;
    let resolved: TokenResult;
    try {
      resolved = { token: await deps.getAccessToken(teacherUid) };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      resolved = {
        error: message.includes('needs-consent')
          ? DEAD_TOKEN_MESSAGE
          : `Could not reach the teacher's Google Drive: ${message}`,
      };
    }
    cache.set(teacherUid, resolved);
    return resolved;
  };
}

async function runPhysicalDelete(
  input: { teacherUid: string; driveFileId: string; storagePath: string },
  deps: OrgMediaDeps,
  tokenFor: (teacherUid: string) => Promise<TokenResult>
): Promise<string | null> {
  let driveFailure: string | null = null;
  if (input.driveFileId) {
    const token = await tokenFor(input.teacherUid);
    if ('error' in token) driveFailure = token.error;
    else {
      try {
        await deps.deleteDriveFile(token.token, input.driveFileId);
      } catch (err) {
        driveFailure =
          err instanceof Error
            ? `Drive delete failed: ${err.message}`
            : 'Drive delete failed.';
      }
    }
  }
  if (input.storagePath) {
    try {
      await deps.deleteStorageObject(input.storagePath);
    } catch (err) {
      return (
        driveFailure ??
        (err instanceof Error
          ? `Storage delete failed: ${err.message}`
          : 'Storage delete failed.')
      );
    }
  }
  return driveFailure;
}

export async function deleteOrgQuizMediaSets(
  input: { orgId: string; targets: readonly DeleteTarget[]; deletedBy: string },
  deps: OrgMediaDeps
): Promise<DeleteMediaResponse> {
  const { db } = deps;
  const teacherMap = await loadOrgTeacherUids(db, input.orgId);
  const results: DeleteItemResult[] = [];
  const tokenFor = createTokenResolver(deps);
  const scanSeats = new Map<string, Promise<unknown>>();

  const deleteTarget = async (
    target: DeleteTarget,
    base: Pick<DeleteItemResult, 'sessionId' | 'responseKey' | 'questionId'>
  ): Promise<void> => {
    const sessionRef = db.collection('quiz_sessions').doc(target.sessionId);
    const sessionSnap = await sessionRef.get();
    const teacherUid = asString(sessionSnap.data()?.teacherUid);
    if (!sessionSnap.exists || !teacherMap.has(teacherUid)) {
      results.push({
        ...base,
        artifactId: '',
        status: 'failed',
        error: 'This response does not belong to your organization.',
      });
      return;
    }

    const responseRef = sessionRef
      .collection('responses')
      .doc(target.responseKey);
    const responseSnap = await responseRef.get();
    if (!responseSnap.exists) {
      results.push({
        ...base,
        artifactId: '',
        status: 'failed',
        error: 'Response not found.',
      });
      return;
    }
    if (
      deps.deleteNormingAudio &&
      target.questionId !== KEPT_PAGES_QUESTION_ID
    ) {
      await deps
        .deleteNormingAudio(
          target.sessionId,
          target.responseKey,
          target.questionId
        )
        .catch((err: unknown) =>
          console.error(
            '[deleteQuizMediaForOrgAdmin] norming cleanup failed',
            safeErr(err)
          )
        );
    }
    const data = responseSnap.data() ?? {};
    const studentUid = asString(data.studentUid);
    const proof =
      target.questionId === KEPT_PAGES_QUESTION_ID
        ? await provenKeptPageIds(
            db,
            {
              teacherUid,
              sessionId: target.sessionId,
              responseKey: target.responseKey,
            },
            data,
            scanSeats
          )
        : NO_KEPT_PAGE_PROOF;
    for (const artifactId of proof.unreadable)
      results.push({
        ...base,
        artifactId,
        status: 'failed',
        error: SCAN_UNREADABLE_MESSAGE,
      });
    const artifacts = collectTargetArtifacts(data, target.questionId, proof);
    if (artifacts.length === 0 && proof.unreadable.size > 0) return;
    if (artifacts.length === 0) {
      results.push({
        ...base,
        artifactId: '',
        status: 'skipped',
        error: 'No media takes on this question.',
      });
      return;
    }

    for (const artifact of artifacts) {
      let claimed = false;
      try {
        const pathInput = {
          kind: artifact.kind,
          storagePath: artifact.storagePath,
          sessionId: target.sessionId,
          responseKey: target.responseKey,
          studentUid,
          teacherUid,
          questionId: target.questionId,
        };
        const owned = await isArtifactStoragePathOwned({
          ...pathInput,
          responseRef,
          response: data,
          artifactId: artifact.id,
          db,
        });
        const storagePath = owned ? artifact.storagePath : '';
        const claim = await claimArtifactForDeletion(
          db,
          responseRef,
          artifact.id,
          deps.now(),
          input.deletedBy,
          artifact.kind === 'paper-page' ? storagePath : ''
        );
        if (claim.kind === 'already-deleted') {
          results.push({
            ...base,
            artifactId: artifact.id,
            status: 'already-deleted',
          });
          continue;
        }
        if (claim.kind === 'in-flight') {
          results.push({
            ...base,
            artifactId: artifact.id,
            status: 'skipped',
            error: IN_FLIGHT_MESSAGE,
          });
          continue;
        }
        claimed = true;
        const cropLeft = !owned && isArtifactStoragePathValid(pathInput);

        const failure =
          (await runPhysicalDelete(
            { teacherUid, driveFileId: claim.driveFileId, storagePath },
            deps,
            tokenFor
          )) ??
          (cropLeft
            ? 'The paper scan image could not be matched to this student, so it was kept.'
            : null);
        if (failure) {
          await writeDeleteFailedEntry(
            db,
            responseRef,
            artifact.id,
            failure,
            deps.now()
          );
          results.push({
            ...base,
            artifactId: artifact.id,
            status: 'failed',
            error: failure,
          });
          continue;
        }
        await finalizeDeletedEntry(db, responseRef, artifact.id);
        results.push({ ...base, artifactId: artifact.id, status: 'deleted' });
      } catch (err) {
        console.error(
          '[deleteQuizMediaForOrgAdmin] take delete failed',
          safeErr(err)
        );
        if (claimed) {
          try {
            await writeDeleteFailedEntry(
              db,
              responseRef,
              artifact.id,
              TAKE_FAILED_MESSAGE,
              deps.now()
            );
          } catch (releaseErr) {
            console.error(
              '[deleteQuizMediaForOrgAdmin] releasing claim failed',
              safeErr(releaseErr)
            );
          }
        }
        results.push({
          ...base,
          artifactId: artifact.id,
          status: 'failed',
          error: TAKE_FAILED_MESSAGE,
        });
      }
    }
  };

  for (const target of input.targets) {
    const base = {
      sessionId: target.sessionId,
      responseKey: target.responseKey,
      questionId: target.questionId,
    };
    try {
      await deleteTarget(target, base);
    } catch (err) {
      console.error(
        '[deleteQuizMediaForOrgAdmin] target delete failed',
        safeErr(err)
      );
      results.push({
        ...base,
        artifactId: '',
        status: 'failed',
        error: TARGET_FAILED_MESSAGE,
      });
    }
  }

  return { results };
}

export interface StuckDeleteTarget {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
}

async function unclaimedKeptPagePath(
  db: Firestore,
  who: { teacherUid: string; sessionId: string; responseKey: string },
  artifactId: string,
  entry: ArchiveEntry
): Promise<string> {
  const { teacherUid } = who;
  const path = asString(entry.claimedStoragePath);
  const parsed = parsePaperPageArtifactId(artifactId);
  if (!parsed || !hasPaperPageStoragePrefix(path, teacherUid)) return '';
  const scan = await db
    .collection('users')
    .doc(teacherUid)
    .collection(PAPER_PAGE_SCANS)
    .doc(parsed.scanId)
    .get();
  const seats: unknown = scan.data()?.seats;
  const taken =
    typeof seats === 'object' &&
    seats !== null &&
    Object.entries(seats).some(([seat, target]) => {
      const t = target as { sessionId?: unknown; responseKey?: unknown } | null;
      return (
        /^[1-9]\d*$/.test(seat) &&
        !(
          t?.sessionId === who.sessionId && t.responseKey === who.responseKey
        ) &&
        paperPageStoragePath(
          teacherUid,
          parsed.scanId,
          Number(seat),
          parsed.page
        ) === path
      );
    });
  return taken ? '' : path;
}

export async function finishStuckMediaDelete(
  input: StuckDeleteTarget,
  deps: OrgMediaDeps
): Promise<void> {
  const { db } = deps;
  const sessionRef = db.collection('quiz_sessions').doc(input.sessionId);
  const sessionSnap = await sessionRef.get();
  const teacherUid = asString(sessionSnap.data()?.teacherUid);
  const responseRef = sessionRef.collection('responses').doc(input.responseKey);
  const responseSnap = await responseRef.get();
  if (!responseSnap.exists) return;
  const data = responseSnap.data() ?? {};
  const entry = readArchiveMap(data)[input.artifactId];
  if (!entry) return;
  const status = asString(entry.archiveStatus);
  const claimed = status === 'deleting';
  const orphaned = asString(entry.orphanedDriveFileId);
  const driveFileId = claimed
    ? asString(entry.driveFileId) || orphaned
    : orphaned;
  const studentUid = asString(data.studentUid);
  const proof = parsePaperPageArtifactId(input.artifactId)
    ? await provenKeptPageIds(
        db,
        {
          teacherUid,
          sessionId: input.sessionId,
          responseKey: input.responseKey,
        },
        data,
        new Map()
      )
    : NO_KEPT_PAGE_PROOF;
  if (proof.unreadable.has(input.artifactId))
    throw new Error(SCAN_UNREADABLE_MESSAGE);
  const artifact = (
    parsePaperPageArtifactId(input.artifactId)
      ? collectKeptPageArtifacts(data, proof)
      : collectQuestionArtifacts(data.answers, input.questionId)
  ).find((a) => a.id === input.artifactId);
  const rawPath = artifact?.storagePath ?? '';
  const ownedPath =
    (claimed || entry.storageCleanupPending === true) &&
    (await isArtifactStoragePathOwned({
      kind: artifact?.kind,
      storagePath: rawPath,
      sessionId: input.sessionId,
      responseKey: input.responseKey,
      studentUid,
      teacherUid,
      questionId: input.questionId,
      responseRef,
      response: data,
      artifactId: input.artifactId,
      db,
    }))
      ? rawPath
      : '';
  const storagePath =
    ownedPath ||
    (claimed && parsePaperPageArtifactId(input.artifactId)
      ? await unclaimedKeptPagePath(
          db,
          { teacherUid, ...input },
          input.artifactId,
          entry
        )
      : '');

  const failure = await runPhysicalDelete(
    { teacherUid, driveFileId, storagePath },
    deps,
    createTokenResolver(deps)
  );
  if (failure) {
    if (claimed) {
      await writeDeleteFailedEntry(
        db,
        responseRef,
        input.artifactId,
        failure,
        deps.now()
      );
    }
    throw new Error(failure);
  }
  if (claimed) {
    await finalizeDeletedEntry(db, responseRef, input.artifactId);
    return;
  }
  await clearDeleteResidue(db, responseRef, input.artifactId);
}

export function buildDefaultOrgMediaDeps(): OrgMediaDeps {
  const db = admin.firestore();
  return {
    db,
    getAccessToken: async (teacherUid) =>
      (
        await refreshGoogleAccessTokenForUid(teacherUid, {
          scope: DRIVE_FILE_SCOPE,
        })
      ).accessToken,
    deleteDriveFile: deleteQuizArchiveDriveFile,
    deleteStorageObject: async (storagePath) => {
      await admin
        .storage()
        .bucket()
        .file(storagePath)
        .delete({ ignoreNotFound: true });
    },
    now: () => Date.now(),
    deleteNormingAudio: async (sessionId, responseKey, questionId) => {
      const norming = await import('./plcNorming');
      await norming.cleanupNormingForResponse(
        {
          db,
          deleteAudio: async (p) => {
            await admin
              .storage()
              .bucket()
              .file(p)
              .delete({ ignoreNotFound: true });
          },
          deleteAudioPrefix: () => Promise.resolve(),
        },
        sessionId,
        responseKey,
        questionId
      );
    },
  };
}

const readId = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

export function parseListRequest(raw: unknown): ListMediaRequest {
  const data = (raw ?? {}) as Record<string, unknown>;
  const orgId = readId(data.orgId);
  if (!orgId || orgId.includes('/')) {
    throw new HttpsError('invalid-argument', 'orgId is required.');
  }
  const teacherUid = readId(data.teacherUid);
  const afterMs = asNumber(data.afterMs);
  const beforeMs = asNumber(data.beforeMs);
  return {
    orgId,
    ...(teacherUid ? { teacherUid } : {}),
    ...(afterMs !== undefined ? { afterMs } : {}),
    ...(beforeMs !== undefined ? { beforeMs } : {}),
  };
}

export function parseDeleteRequest(raw: unknown): DeleteMediaRequest {
  const data = (raw ?? {}) as Record<string, unknown>;
  const orgId = readId(data.orgId);
  if (!orgId || orgId.includes('/')) {
    throw new HttpsError('invalid-argument', 'orgId is required.');
  }
  const rawTargets = Array.isArray(data.targets) ? data.targets : null;
  if (!rawTargets || rawTargets.length === 0) {
    throw new HttpsError('invalid-argument', 'targets is required.');
  }
  if (rawTargets.length > MAX_DELETE_TARGETS) {
    throw new HttpsError(
      'invalid-argument',
      `At most ${MAX_DELETE_TARGETS} targets per request.`
    );
  }
  const targets: DeleteTarget[] = rawTargets.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const sessionId = readId(item.sessionId);
    const responseKey = readId(item.responseKey);
    const questionId = readId(item.questionId);
    if (!sessionId || !responseKey || !questionId) {
      throw new HttpsError(
        'invalid-argument',
        'sessionId, responseKey and questionId are required on every target.'
      );
    }
    if ([sessionId, responseKey].some((v) => v.includes('/'))) {
      throw new HttpsError('invalid-argument', 'Malformed identifier.');
    }
    return { sessionId, responseKey, questionId };
  });
  return { orgId, targets };
}

export const callerEmailFrom = (token: {
  email?: unknown;
  email_verified?: unknown;
}): string => {
  const email = asString(token.email).trim().toLowerCase();
  if (!email) {
    throw new HttpsError(
      'permission-denied',
      'Caller must have an email address.'
    );
  }
  if (token.email_verified !== true) {
    throw new HttpsError('permission-denied', 'Caller email must be verified.');
  }
  return email;
};

export const listQuizMediaForOrgAdmin = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
  },
  async (request): Promise<ListMediaResponse> => {
    await assertViewAsAllowed(request, { read: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const parsed = parseListRequest(request.data);
    const db = admin.firestore();
    await assertOrgMediaAdmin(
      db,
      parsed.orgId,
      callerEmailFrom(request.auth.token)
    );
    return listOrgQuizMedia(parsed, { db });
  }
);

export const deleteQuizMediaForOrgAdmin = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 300,
    cors: ALLOWED_ORIGINS,
    secrets: QUIZ_MEDIA_ARCHIVE_SECRETS,
  },
  async (request): Promise<DeleteMediaResponse> => {
    await assertViewAsAllowed(request);
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const parsed = parseDeleteRequest(request.data);
    const db = admin.firestore();
    await assertOrgMediaAdmin(
      db,
      parsed.orgId,
      callerEmailFrom(request.auth.token)
    );
    return deleteOrgQuizMediaSets(
      { ...parsed, deletedBy: request.auth.uid },
      buildDefaultOrgMediaDeps()
    );
  }
);
