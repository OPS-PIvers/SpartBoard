import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import { FieldPath, type Firestore } from 'firebase-admin/firestore';
import './functionsInit';
import { provenGoogleEmailForUid } from './mailRecipients';
import {
  archiveQuizArtifactCore,
  buildDefaultArchiveDeps,
  computeHasStuckArchive,
  retryStorageCleanup,
  QUIZ_MEDIA_ARCHIVE_SECRETS,
  type ArchiveArtifactRequest,
  type ArchiveResult,
} from './quizMediaArchive';
import { readPaperHandwritingQuota } from './paperHandwritingQuota';
import {
  MAX_JOB_ATTEMPTS,
  findCropArtifactId,
  isVerifiedAdmin,
  parseJob,
  requeuePaperJob,
  seatFromJobId,
  type RequeueOutcome,
} from './paperTranscriptionWorker';
import {
  PAPER_PAGE_PREFIX,
  PAPER_PAGE_SCANS,
  PAPER_PRIVATE_SUBCOLLECTION,
  PAPER_TRANSCRIPTION_JOBS,
  PAPER_WRITTEN_CROP_PREFIX,
  paperPageArtifactId,
  type PaperTranscriptionJobStatus,
} from './paperWrittenTypes';
import { safeErr } from './safeLog';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export const QUEUED_STUCK_MS = 30 * MINUTE;
export const FAILED_RETRY_DELAY_MS = 30 * MINUTE;
export const FAILED_RETRY_WINDOW_MS = DAY;
export const MAX_AUTO_ATTEMPTS = 3;
export const OVER_QUOTA_RETRY_WINDOW_MS = 8 * DAY;
export const JOB_QUERY_LIMIT = 200;
export const MAX_JOBS_PER_PASS = 5000;

export const UNIMPORTED_CROP_MS = 7 * DAY;
export const AWAITING_DRIVE_HOLD_MS = 60 * DAY;
export const AWAITING_DRIVE_WARN_MS = AWAITING_DRIVE_HOLD_MS - 7 * DAY;
export const CROP_LIST_PAGE = 1000;
export const MAX_CROPS_PER_RUN = 10000;
export const MAX_OBJECTS_PER_OWNER_PER_RUN = 2000;

const SWEEP_STATE_COLLECTION = 'paper_sweep_state';
const SCAN_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
export const MAX_LISTED_QUIZZES = 10;

export interface JobSweepDeps {
  db: Firestore;
  now: () => number;
  isAdmin: (uid: string) => Promise<boolean>;
}

export interface JobSweepSummary {
  stuckRunning: number;
  stuckQueued: number;
  failed: number;
  overQuota: number;
  requeued: number;
  superseded: number;
  skipped: number;
}

function startOfUtcDay(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function jobOwner(ref: admin.firestore.DocumentReference): string | null {
  return ref.parent.parent?.id ?? null;
}

async function jobsWhere(
  db: Firestore,
  status: PaperTranscriptionJobStatus,
  field: 'leaseUntil' | 'createdAt' | 'updatedAt',
  before: number,
  after?: number
) {
  const base = db
    .collectionGroup(PAPER_TRANSCRIPTION_JOBS)
    .where('status', '==', status)
    .where(field, '<', before);
  const bounded = after === undefined ? base : base.where(field, '>', after);
  const docs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  while (docs.length < MAX_JOBS_PER_PASS) {
    const ordered = bounded.orderBy(field).limit(JOB_QUERY_LIMIT);
    const page = (
      await (
        docs.length ? ordered.startAfter(docs[docs.length - 1]) : ordered
      ).get()
    ).docs;
    docs.push(...page);
    if (page.length < JOB_QUERY_LIMIT) break;
  }
  return docs;
}

export async function runPaperJobSweep(
  deps: JobSweepDeps
): Promise<JobSweepSummary> {
  const { db } = deps;
  const now = deps.now();
  const summary: JobSweepSummary = {
    stuckRunning: 0,
    stuckQueued: 0,
    failed: 0,
    overQuota: 0,
    requeued: 0,
    superseded: 0,
    skipped: 0,
  };
  const tally = (outcome: RequeueOutcome) => {
    summary[outcome]++;
  };

  for (const doc of await jobsWhere(db, 'running', 'leaseUntil', now)) {
    const uid = jobOwner(doc.ref);
    if (!uid) continue;
    summary.stuckRunning++;
    tally(
      await requeuePaperJob(db, uid, doc.id, {
        now,
        maxAttempt: MAX_JOB_ATTEMPTS,
        allowStatuses: ['running'],
      })
    );
  }

  for (const doc of await jobsWhere(
    db,
    'queued',
    'createdAt',
    now - QUEUED_STUCK_MS
  )) {
    const uid = jobOwner(doc.ref);
    if (!uid) continue;
    summary.stuckQueued++;
    tally(
      await requeuePaperJob(db, uid, doc.id, {
        now,
        maxAttempt: MAX_JOB_ATTEMPTS,
        allowStatuses: ['queued'],
      })
    );
  }

  for (const doc of await jobsWhere(
    db,
    'failed',
    'updatedAt',
    now - FAILED_RETRY_DELAY_MS,
    now - FAILED_RETRY_WINDOW_MS
  )) {
    const uid = jobOwner(doc.ref);
    if (!uid) continue;
    summary.failed++;
    tally(
      await requeuePaperJob(db, uid, doc.id, {
        now,
        maxAttempt: MAX_AUTO_ATTEMPTS,
        allowStatuses: ['failed'],
      })
    );
  }

  const hasPagesLeft = new Map<string, boolean>();
  for (const doc of await jobsWhere(
    db,
    'over-quota',
    'updatedAt',
    startOfUtcDay(now),
    now - OVER_QUOTA_RETRY_WINDOW_MS
  )) {
    const uid = jobOwner(doc.ref);
    if (!uid) continue;
    summary.overQuota++;
    let left = hasPagesLeft.get(uid);
    if (left === undefined) {
      const quota = await readPaperHandwritingQuota(db, {
        uid,
        isAdmin: await deps.isAdmin(uid),
        nowMs: now,
      });
      left = !quota.geminiDisabled && quota.remaining >= 1;
      hasPagesLeft.set(uid, left);
    }
    if (!left) {
      summary.skipped++;
      continue;
    }
    tally(
      await requeuePaperJob(db, uid, doc.id, {
        now,
        maxAttempt: MAX_JOB_ATTEMPTS,
        allowStatuses: ['over-quota'],
      })
    );
  }

  return summary;
}

export interface ListedCrop {
  path: string;
  createdMs: number;
}

type ListObjects = (
  pageToken?: string,
  startOffset?: string
) => Promise<{ crops: ListedCrop[]; nextPageToken?: string }>;

export interface CropSweepDeps {
  db: Firestore;
  now: () => number;
  listCrops: ListObjects;
  listPages?: ListObjects;
  deleteCrop: (path: string) => Promise<void>;
  archive: (input: ArchiveArtifactRequest) => Promise<ArchiveResult>;
  cleanUpStorage?: (input: ArchiveArtifactRequest) => Promise<void>;
  getTeacherEmail: (uid: string) => Promise<string | null>;
}

export interface CropSweepSummary {
  listed: number;
  unimportedDeleted: number;
  staleDeleted: number;
  archived: number;
  expired: number;
  warned: number;
  mailQueued: number;
  pagesListed: number;
  pagesUnimportedDeleted: number;
  pagesStaleDeleted: number;
  pagesArchived: number;
  pagesCleanedUp: number;
  pagesExpired: number;
  pagesWarned: number;
}

export interface ParsedCropPath {
  uid: string;
  scanId: string;
  seat: number;
  questionId: string;
}

export function parseCropPath(path: string): ParsedCropPath | null {
  const parts = path.split('/');
  if (parts.length !== 5 || parts[0] !== PAPER_WRITTEN_CROP_PREFIX) return null;
  const [, uid, scanId, seatText, file] = parts;
  const seat = Number(seatText);
  const dot = file.lastIndexOf('.');
  const questionId = dot > 0 ? file.slice(0, dot) : '';
  if (
    !uid ||
    !SCAN_ID_RE.test(scanId) ||
    !questionId ||
    !Number.isInteger(seat) ||
    seat < 0
  )
    return null;
  return { uid, scanId, seat, questionId };
}

export interface ParsedPagePath {
  uid: string;
  scanId: string;
  seat: number;
  page: number;
}

export function parsePagePath(path: string): ParsedPagePath | null {
  const parts = path.split('/');
  if (parts.length !== 5 || parts[0] !== PAPER_PAGE_PREFIX) return null;
  const [, uid, scanId, seatText, file] = parts;
  const page = /^([1-9]\d?)\.webp$/.exec(file);
  if (!uid || !SCAN_ID_RE.test(scanId) || !page || !/^[1-9]\d*$/.test(seatText))
    return null;
  return { uid, scanId, seat: Number(seatText), page: Number(page[1]) };
}

interface ExpiringItem {
  quizTitle: string;
  removeOn: number;
  kind?: 'page';
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function buildExpiryWarningEmail(items: readonly ExpiringItem[]): {
  subject: string;
  text: string;
} {
  const first = Math.min(...items.map((i) => i.removeOn));
  const date = new Date(first).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    timeZone: 'America/Chicago',
  });
  const titles = Array.from(new Set(items.map((i) => i.quizTitle)));
  const listed = titles.slice(0, MAX_LISTED_QUIZZES).map((t) => `- ${t}`);
  if (titles.length > listed.length) {
    listed.push(`- ...and ${titles.length - listed.length} more`);
  }
  const n = items.length;
  const pages = items.filter((i) => i.kind === 'page').length;
  const crops = n - pages;
  const subjectNoun =
    pages === 0
      ? plural(n, 'handwritten answer')
      : crops === 0
        ? plural(n, 'scanned page')
        : plural(n, 'scanned image');
  const held =
    pages === 0
      ? `${plural(n, 'handwritten answer image')} from scanned quizzes`
      : crops === 0
        ? `${plural(n, 'scanned page')} of students' paper quizzes`
        : `${plural(crops, 'handwritten answer image')} and ${plural(pages, 'scanned page')} from paper quizzes`;
  const keptNote =
    pages === 0
      ? 'Typed transcripts and grades are kept.'
      : crops === 0
        ? 'Scores and grades are kept.'
        : 'Scores, typed transcripts and grades are kept.';
  return {
    subject: `Spartboard: ${subjectNoun} will be removed on ${date}`,
    text: [
      `Spartboard is holding ${held} because Google Drive is not connected. ${
        n === 1 ? 'It' : 'They'
      } will be removed starting ${date}. ${keptNote}`,
      '',
      ...listed,
      '',
      'To keep the images, connect Google Drive in Spartboard before then.',
    ].join('\n'),
  };
}

interface ScanTargets {
  bySeat: Map<
    number,
    {
      sessionId: string;
      responseKey: string;
      retryable?: boolean;
    }
  >;
}

type ArchiveMapData = Record<string, Record<string, unknown>>;

const archiveEntryOf = (
  data: Record<string, unknown> | undefined,
  artifactId: string
): Record<string, unknown> | undefined =>
  ((data?.artifactArchive ?? {}) as ArchiveMapData)[artifactId];

const isDeleteOwned = (status: unknown): boolean =>
  status === 'deleting' || status === 'deleted' || status === 'delete-failed';

export async function runPaperCropSweep(
  deps: CropSweepDeps
): Promise<CropSweepSummary> {
  const { db } = deps;
  const now = deps.now();
  const summary: CropSweepSummary = {
    listed: 0,
    unimportedDeleted: 0,
    staleDeleted: 0,
    archived: 0,
    expired: 0,
    warned: 0,
    mailQueued: 0,
    pagesListed: 0,
    pagesUnimportedDeleted: 0,
    pagesStaleDeleted: 0,
    pagesArchived: 0,
    pagesCleanedUp: 0,
    pagesExpired: 0,
    pagesWarned: 0,
  };

  const scanJobs = new Map<string, ScanTargets>();
  const loadScanJobs = async (uid: string, scanId: string) => {
    const key = `${uid}/${scanId}`;
    let found = scanJobs.get(key);
    if (found) return found;
    const snap = await db
      .collection('users')
      .doc(uid)
      .collection(PAPER_TRANSCRIPTION_JOBS)
      .where('scanId', '==', scanId)
      .get();
    found = { bySeat: new Map() };
    for (const doc of snap.docs) {
      const job = parseJob(doc.data());
      const seat = job ? seatFromJobId(doc.id, scanId) : null;
      if (!job || seat === null) continue;
      const updatedAt = Number(doc.data().updatedAt) || 0;
      const retryable =
        job.status === 'queued' ||
        job.status === 'running' ||
        (job.status === 'failed' && updatedAt > now - FAILED_RETRY_WINDOW_MS) ||
        (job.status === 'over-quota' &&
          updatedAt > now - OVER_QUOTA_RETRY_WINDOW_MS);
      found.bySeat.set(seat, {
        sessionId: job.sessionId,
        responseKey: job.responseKey,
        retryable: retryable || found.bySeat.get(seat)?.retryable === true,
      });
    }
    scanJobs.set(key, found);
    return found;
  };
  const pageScans = new Map<string, ScanTargets>();
  const loadPageScan = async (uid: string, scanId: string) => {
    const key = `${uid}/${scanId}`;
    let found = pageScans.get(key);
    if (found) return found;
    const seats: unknown = (
      await db
        .collection('users')
        .doc(uid)
        .collection(PAPER_PAGE_SCANS)
        .doc(scanId)
        .get()
    ).data()?.seats;
    found = { bySeat: new Map() };
    for (const [seat, target] of Object.entries(
      typeof seats === 'object' && seats !== null ? seats : {}
    )) {
      const t = target as { sessionId?: unknown; responseKey?: unknown };
      if (typeof t?.sessionId !== 'string' || typeof t.responseKey !== 'string')
        continue;
      found.bySeat.set(Number(seat), {
        sessionId: t.sessionId,
        responseKey: t.responseKey,
      });
    }
    pageScans.set(key, found);
    return found;
  };
  const newerScanQuestions = new Map<string, Set<string>>();
  const loadNewerScanQuestions = async (scanId: string) => {
    let found = newerScanQuestions.get(scanId);
    if (found) return found;
    const snap = await db
      .collectionGroup(PAPER_PRIVATE_SUBCOLLECTION)
      .where('newerScan.scanId', '==', scanId)
      .get();
    found = new Set(snap.docs.map((d) => d.id));
    newerScanQuestions.set(scanId, found);
    return found;
  };
  const titles = new Map<string, string>();
  const quizTitle = async (sessionId: string) => {
    let title = titles.get(sessionId);
    if (title === undefined) {
      const data = (
        await db.collection('quiz_sessions').doc(sessionId).get()
      ).data();
      title =
        typeof data?.quizTitle === 'string' && data.quizTitle.trim()
          ? data.quizTitle.trim()
          : 'Untitled quiz';
      titles.set(sessionId, title);
    }
    return title;
  };
  const noDrive = new Set<string>();
  const expiring = new Map<
    string,
    {
      item: ExpiringItem;
      responseRef: admin.firestore.DocumentReference;
      artifactId: string;
    }[]
  >();

  async function holdForDrive(
    path: string,
    uid: string,
    request: ArchiveArtifactRequest,
    entry: Record<string, unknown>,
    kind: ExpiringItem['kind']
  ): Promise<'expired' | 'archived' | 'warned' | 'held'> {
    const { artifactId } = request;
    const responseRef = db
      .collection('quiz_sessions')
      .doc(request.sessionId)
      .collection('responses')
      .doc(request.responseKey);
    const since =
      typeof entry.awaitingDriveSince === 'number'
        ? entry.awaitingDriveSince
        : now;

    if (now - since >= AWAITING_DRIVE_HOLD_MS) {
      const expired = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(responseRef);
        const current = archiveEntryOf(fresh.data(), artifactId);
        if (current?.archiveStatus !== 'awaiting-drive') return false;
        tx.set(
          responseRef,
          {
            artifactArchive: {
              [artifactId]: {
                archiveStatus: 'lost',
                archiveError:
                  'Removed after 60 days without Google Drive connected.',
                lastAttemptAt: now,
              },
            },
          },
          { merge: true }
        );
        return true;
      });
      if (!expired) return 'held';
      await deps.deleteCrop(path);
      return 'expired';
    }

    if (!noDrive.has(uid)) {
      const result = await deps.archive(request);
      if (result.archiveStatus === 'archived') return 'archived';
      if (result.archiveStatus !== 'awaiting-drive') return 'held';
      noDrive.add(uid);
    }

    if (
      now - since < AWAITING_DRIVE_WARN_MS ||
      typeof entry.expiryWarnedAt === 'number'
    ) {
      return 'held';
    }
    const list = expiring.get(uid) ?? [];
    list.push({
      item: {
        quizTitle: await quizTitle(request.sessionId),
        removeOn: since + AWAITING_DRIVE_HOLD_MS,
        ...(kind ? { kind } : {}),
      },
      responseRef,
      artifactId,
    });
    expiring.set(uid, list);
    return 'warned';
  }

  async function sweepOneCrop(
    path: string,
    c: ParsedCropPath,
    createdMs: number
  ): Promise<void> {
    const jobs = await loadScanJobs(c.uid, c.scanId);
    const target = jobs.bySeat.get(c.seat);
    if (!target) {
      const kept = await loadNewerScanQuestions(c.scanId);
      if (kept.has(c.questionId)) return;
      await deps.deleteCrop(path);
      summary.unimportedDeleted++;
      return;
    }
    const responseRef = db
      .collection('quiz_sessions')
      .doc(target.sessionId)
      .collection('responses')
      .doc(target.responseKey);
    const [response, privateDoc] = await Promise.all([
      responseRef.get(),
      responseRef
        .collection(PAPER_PRIVATE_SUBCOLLECTION)
        .doc(c.questionId)
        .get(),
    ]);
    const data = response.data();
    const answers = Array.isArray(data?.answers)
      ? (data.answers as Array<Record<string, unknown>>)
      : [];
    const answer = answers.find((a) => a?.questionId === c.questionId);
    const newerScan = privateDoc.data()?.newerScan as
      { scanId?: unknown } | undefined;
    const referenced =
      answer?.paperScanId === c.scanId || newerScan?.scanId === c.scanId;
    if (!referenced) {
      await deps.deleteCrop(path);
      summary.staleDeleted++;
      return;
    }
    const artifactId = findCropArtifactId(answers, c.questionId, path);
    if (!artifactId) return;
    let entry = archiveEntryOf(data, artifactId);
    if (entry === undefined) {
      if (target.retryable) return;
      const request: ArchiveArtifactRequest = {
        sessionId: target.sessionId,
        responseKey: target.responseKey,
        questionId: c.questionId,
        artifactId,
      };
      if (!noDrive.has(c.uid)) {
        const result = await deps.archive(request);
        if (result.archiveStatus === 'archived') {
          summary.archived++;
          return;
        }
        if (result.archiveStatus !== 'awaiting-drive') return;
        noDrive.add(c.uid);
      }
      entry =
        (await anchorAwaitingDrive(
          responseRef,
          artifactId,
          createdMs > 0 ? Math.min(createdMs, now) : now
        )) ?? undefined;
    }
    if (entry?.archiveStatus !== 'awaiting-drive') return;
    const outcome = await holdForDrive(
      path,
      c.uid,
      {
        sessionId: target.sessionId,
        responseKey: target.responseKey,
        questionId: c.questionId,
        artifactId,
      },
      entry,
      undefined
    );
    if (outcome !== 'held') summary[outcome]++;
  }

  async function sweepOnePage(
    path: string,
    p: ParsedPagePath | null,
    createdMs: number
  ): Promise<void> {
    const settled = now - createdMs >= UNIMPORTED_CROP_MS;
    const target = p
      ? (await loadPageScan(p.uid, p.scanId)).bySeat.get(p.seat)
      : undefined;
    if (!p || !target) {
      if (!settled) return;
      await deps.deleteCrop(path);
      summary.pagesUnimportedDeleted++;
      return;
    }
    const artifactId = paperPageArtifactId(p.scanId, p.page);
    const responseRef = db
      .collection('quiz_sessions')
      .doc(target.sessionId)
      .collection('responses')
      .doc(target.responseKey);
    const data = (await responseRef.get()).data();
    const pages = Array.isArray(data?.paperPages)
      ? (data.paperPages as Array<Record<string, unknown>>)
      : [];
    const referenced = pages.some(
      (a) =>
        a?.id === artifactId &&
        a.kind === 'paper-page' &&
        a.storagePath === path
    );
    if (!referenced) {
      if (!settled) return;
      await deps.deleteCrop(path);
      summary.pagesStaleDeleted++;
      return;
    }
    const request: ArchiveArtifactRequest = {
      sessionId: target.sessionId,
      responseKey: target.responseKey,
      questionId: '',
      artifactId,
    };
    const entry = archiveEntryOf(data, artifactId);
    const status = entry?.archiveStatus;
    if (isDeleteOwned(status) || status === 'lost') return;
    if (typeof entry?.driveFileId === 'string') {
      if (!deps.cleanUpStorage) return;
      await deps.cleanUpStorage(request);
      summary.pagesCleanedUp++;
      return;
    }
    if (status !== 'awaiting-drive' && !noDrive.has(p.uid)) {
      const result = await deps.archive(request);
      if (result.archiveStatus === 'archived') {
        summary.pagesArchived++;
        return;
      }
      if (result.archiveStatus !== 'awaiting-drive') return;
      noDrive.add(p.uid);
    }
    if (status !== 'awaiting-drive' && !noDrive.has(p.uid)) return;
    const held = await anchorAwaitingDrive(
      responseRef,
      artifactId,
      createdMs > 0 ? Math.min(createdMs, now) : now
    );
    if (!held) return;
    const outcome = await holdForDrive(path, p.uid, request, held, 'page');
    if (outcome === 'expired') summary.pagesExpired++;
    if (outcome === 'archived') summary.pagesArchived++;
    if (outcome === 'warned') summary.pagesWarned++;
  }

  async function anchorAwaitingDrive(
    responseRef: admin.firestore.DocumentReference,
    artifactId: string,
    since: number
  ): Promise<Record<string, unknown> | null> {
    return db.runTransaction(async (tx) => {
      const fresh = await tx.get(responseRef);
      const archive: ArchiveMapData = {
        ...((fresh.data()?.artifactArchive ?? {}) as ArchiveMapData),
      };
      const current = archive[artifactId];
      const status = current?.archiveStatus;
      if (
        (status !== undefined &&
          status !== 'failed' &&
          status !== 'awaiting-drive') ||
        typeof current?.driveFileId === 'string'
      ) {
        return null;
      }
      const previous =
        typeof current?.awaitingDriveSince === 'number'
          ? current.awaitingDriveSince
          : Infinity;
      const anchored = Math.min(previous, since);
      const next = {
        ...(current ?? {}),
        archiveStatus: 'awaiting-drive',
        awaitingDriveSince: anchored,
      };
      if (status === 'awaiting-drive' && previous === anchored) return next;
      archive[artifactId] = next;
      tx.set(
        responseRef,
        {
          artifactArchive: {
            [artifactId]: {
              archiveStatus: 'awaiting-drive',
              awaitingDriveSince: anchored,
            },
          },
          hasStuckArchive: computeHasStuckArchive(archive),
        },
        { merge: true }
      );
      return next;
    });
  }

  async function walk(
    list: ListObjects,
    prefix: string,
    count: 'listed' | 'pagesListed',
    visit: (object: ListedCrop) => Promise<void>
  ): Promise<void> {
    const stateRef = db.collection(SWEEP_STATE_COLLECTION).doc(prefix);
    const stored = ((await stateRef.get()).data()?.cursors ?? {}) as Record<
      string,
      string
    >;
    const cursors: Record<string, string> = { ...stored };
    const perOwner = new Map<string, number>();
    const started = new Set<string>();
    let token: string | undefined;
    let offset: string | undefined;
    do {
      const page = await list(token, offset);
      token = page.nextPageToken;
      offset = undefined;
      for (const object of page.crops) {
        const owner = object.path.split('/')[1] ?? '';
        if (summary[count] >= MAX_CROPS_PER_RUN) {
          if (started.has(owner)) cursors[owner] = object.path;
          break;
        }
        if (!started.has(owner)) {
          started.add(owner);
          const resume = cursors[owner];
          delete cursors[owner];
          if (resume && object.path < resume) {
            token = undefined;
            offset = resume;
            break;
          }
        }
        const seen = (perOwner.get(owner) ?? 0) + 1;
        perOwner.set(owner, seen);
        if (seen > MAX_OBJECTS_PER_OWNER_PER_RUN) {
          cursors[owner] = object.path;
          token = undefined;
          offset = `${prefix}/${owner}0`;
          break;
        }
        summary[count]++;
        await visit(object);
      }
    } while ((token || offset) && summary[count] < MAX_CROPS_PER_RUN);
    if (JSON.stringify(cursors) !== JSON.stringify(stored)) {
      await stateRef.set({ cursors, updatedAt: now });
    }
  }

  await walk(
    deps.listCrops,
    PAPER_WRITTEN_CROP_PREFIX,
    'listed',
    async (crop) => {
      if (now - crop.createdMs < UNIMPORTED_CROP_MS) return;
      const parsed = parseCropPath(crop.path);
      try {
        if (!parsed) {
          await deps.deleteCrop(crop.path);
          summary.unimportedDeleted++;
          return;
        }
        await sweepOneCrop(crop.path, parsed, crop.createdMs);
      } catch (error) {
        console.error(
          '[paperTranscriptionSweep] crop',
          crop.path,
          safeErr(error)
        );
      }
    }
  );

  if (deps.listPages) {
    await walk(
      deps.listPages,
      PAPER_PAGE_PREFIX,
      'pagesListed',
      async (object) => {
        try {
          await sweepOnePage(
            object.path,
            parsePagePath(object.path),
            object.createdMs
          );
        } catch (error) {
          console.error(
            '[paperTranscriptionSweep] page',
            object.path,
            safeErr(error)
          );
        }
      }
    );
  }

  const day = new Date(now).toISOString().slice(0, 10);
  for (const [uid, held] of expiring) {
    try {
      const email = await deps.getTeacherEmail(uid);
      if (!email) continue;
      await db
        .collection('mail')
        .doc(`paper-crops-expiring-${uid}-${day}`)
        .set({
          to: [email],
          message: buildExpiryWarningEmail(held.map((h) => h.item)),
        });
      summary.mailQueued++;
      for (const { responseRef, artifactId } of held) {
        await responseRef.update(
          new FieldPath('artifactArchive', artifactId, 'expiryWarnedAt'),
          now
        );
      }
    } catch (error) {
      console.error('[paperTranscriptionSweep] warning', uid, safeErr(error));
    }
  }

  return summary;
}

export const sweepPaperTranscriptionJobs = onSchedule(
  {
    schedule: 'every 5 minutes',
    timeZone: 'America/Chicago',
    memory: '256MiB',
    maxInstances: 1,
    timeoutSeconds: 300,
  },
  async () => {
    const summary = await runPaperJobSweep({
      db: admin.firestore(),
      now: () => Date.now(),
      isAdmin: isVerifiedAdmin,
    });
    console.log('[sweepPaperTranscriptionJobs]', JSON.stringify(summary));
  }
);

export const sweepPaperWrittenCrops = onSchedule(
  {
    schedule: '15 2 * * *',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: QUIZ_MEDIA_ARCHIVE_SECRETS,
  },
  async () => {
    const bucket = admin.storage().bucket();
    const archiveDeps = buildDefaultArchiveDeps();
    const listUnder =
      (prefix: string) => async (pageToken?: string, startOffset?: string) => {
        const [files, next] = await bucket.getFiles({
          prefix: `${prefix}/`,
          maxResults: CROP_LIST_PAGE,
          autoPaginate: false,
          ...(pageToken ? { pageToken } : {}),
          ...(startOffset ? { startOffset } : {}),
        });
        return {
          crops: files.map((f) => ({
            path: f.name,
            createdMs: Date.parse(String(f.metadata.timeCreated ?? '')) || 0,
          })),
          nextPageToken: (next as { pageToken?: string } | null)?.pageToken,
        };
      };
    const summary = await runPaperCropSweep({
      db: admin.firestore(),
      now: () => Date.now(),
      listCrops: listUnder(PAPER_WRITTEN_CROP_PREFIX),
      listPages: listUnder(PAPER_PAGE_PREFIX),
      deleteCrop: async (path) => {
        await bucket.file(path).delete({ ignoreNotFound: true });
      },
      archive: (input) =>
        archiveQuizArtifactCore({ ...input, callerUid: null }, archiveDeps),
      cleanUpStorage: (input) => retryStorageCleanup(input, archiveDeps),
      getTeacherEmail: (uid) => provenGoogleEmailForUid(admin.auth(), uid),
    });
    console.log('[sweepPaperWrittenCrops]', JSON.stringify(summary));
  }
);
