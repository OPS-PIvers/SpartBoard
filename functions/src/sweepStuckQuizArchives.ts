/**
 * Hourly straggler sweep for quiz media archival.
 *
 * `archiveQuizMediaArtifact` runs on the critical path of every upload, but a
 * transient Drive/ffmpeg failure (or a student closing the tab mid-archive)
 * leaves an artifact parked at `'syncing'`/`'failed'`. Firebase Storage is only
 * a transit buffer, so those cannot sit for days: this sweep retries anything
 * older than `STUCK_ARCHIVE_AGE_MS` (2 hours) and emails the owning teacher
 * once per run about what is still stuck.
 *
 * `artifactArchive` is a map field, and Firestore cannot query into map values,
 * so responses carry a server-maintained `hasStuckArchive` boolean written by
 * the archival core. That keeps this a narrow indexed collection-group query
 * instead of a full scan. Paginated + capped, mirroring
 * `expireActivityWallShares.ts` / `finalizeIdleQuizAttempts.ts`.
 */
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from './firebaseAdmin';
import {
  archiveQuizArtifactCore,
  buildDefaultArchiveDeps,
  computeHasStuckArchive,
  isLostArchiveError,
  noDriveArchiveNotice,
  parsePaperPageArtifactId,
  retryStorageCleanup,
  QUIZ_MEDIA_ARCHIVE_SECRETS,
  STUCK_ARCHIVE_AGE_MS,
} from './quizMediaArchive';
import {
  KEPT_PAGES_QUESTION_ID,
  buildDefaultOrgMediaDeps,
  finishStuckMediaDelete,
} from './deleteQuizMediaForOrgAdmin';
import './functionsInit';
import { pendingArtifactsWithoutArchive, turnedInAtMs } from './pendingTakes';
import { provenGoogleEmailForUid } from './mailRecipients';
import { safeErr } from './safeLog';

type Firestore = admin.firestore.Firestore;

export { STUCK_ARCHIVE_AGE_MS };
/** Runaway guard, not an expected volume. */
export const MAX_RESPONSES_PER_RUN = 2000;
export const RESPONSE_PAGE_SIZE = 200;
// Of the 540 s timeout: leaves room for one in-flight retry (transcode capped at 60 s) and the mail step.
export const SWEEP_WORK_BUDGET_MS = 420_000;
/** Bounds one teacher's email body; the rest is summarized as a count. */
export const MAX_LISTED_STRAGGLERS = 25;

export interface StuckArtifact {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifactId: string;
}

export interface SweepDeps {
  archiveOne: (input: StuckArtifact) => Promise<void>;
  /** Second pass: the Drive copy exists, only the transit object is owed. */
  cleanUpStorage: (input: StuckArtifact) => Promise<void>;
  /** Third pass: a compliance delete still owes Drive or Storage bytes. */
  finishDelete: (input: StuckArtifact) => Promise<void>;
  /** True when the rejection settled the entry at the terminal 'lost'. */
  isPermanentFailure: (error: unknown) => boolean;
  /** Non-null when the attempt failed only because the teacher's Drive is not connected. */
  noDriveNotice?: (error: unknown) => { firstNotice: boolean } | null;
  getTeacherEmail: (teacherUid: string) => Promise<string | null>;
  /** Real name where the roster resolves it, else `Pin{pin}` — never a raw uid. */
  resolveStudentLabel: (
    teacherUid: string,
    studentUid: string,
    pin: string
  ) => Promise<string>;
  now: () => number;
}

export interface SweepSummary {
  scanned: number;
  retried: number;
  recovered: number;
  stillStuck: number;
  /** Retries that gave up for good this run; each is mailed exactly once. */
  lost: number;
  cleanedUp: number;
  deletesFinished: number;
  mailQueued: number;
}

interface ArchiveEntry {
  archiveStatus?: unknown;
  attemptCount?: unknown;
  archiveStartedAt?: unknown;
  lastAttemptAt?: unknown;
  archiveError?: unknown;
  storageCleanupPending?: unknown;
  deletedAt?: unknown;
  deleteAttemptedAt?: unknown;
  orphanedDriveFileId?: unknown;
  awaitingDriveSince?: unknown;
}

/** Statuses a compliance delete owns; the sweep must never re-archive these. */
export function isDeleteOwnedEntry(entry: ArchiveEntry | undefined): boolean {
  const status = entry?.archiveStatus;
  return (
    status === 'deleting' || status === 'deleted' || status === 'delete-failed'
  );
}

/**
 * A delete that never confirmed its bytes. A `'deleting'` claim is retry-
 * eligible once it ages past the same window archives use; a settled tombstone
 * qualifies only while it still carries an orphaned Drive copy or an unswept
 * transit object.
 */
export function needsDeleteCompletion(
  entry: ArchiveEntry | undefined,
  now: number
): boolean {
  if (entry?.archiveStatus === 'deleting') {
    const started =
      typeof entry.deleteAttemptedAt === 'number' ? entry.deleteAttemptedAt : 0;
    const claimed = typeof entry.deletedAt === 'number' ? entry.deletedAt : 0;
    const lastTouched = Math.max(started, claimed);
    return lastTouched === 0 || now - lastTouched >= STUCK_ARCHIVE_AGE_MS;
  }
  if (!isDeleteOwnedEntry(entry)) return false;
  return (
    typeof entry?.orphanedDriveFileId === 'string' ||
    entry?.storageCleanupPending === true
  );
}

/**
 * Stuck = still syncing/failed AND untouched for longer than the threshold.
 * The window measures from the most recent of `archiveStartedAt` /
 * `lastAttemptAt`; an entry carrying neither has no timestamp to age against
 * and is left alone rather than retried on every run. A terminal `'lost'`
 * entry is never stuck — that is what stops the forever-retry loop.
 */
export function isStuckArchiveEntry(
  entry: ArchiveEntry | undefined,
  now: number
): boolean {
  const status = entry?.archiveStatus;
  if (status !== 'syncing' && status !== 'failed') return false;
  const started =
    typeof entry?.archiveStartedAt === 'number' ? entry.archiveStartedAt : null;
  const attempted =
    typeof entry?.lastAttemptAt === 'number' ? entry.lastAttemptAt : null;
  if (started === null && attempted === null) return false;
  const lastTouched = Math.max(started ?? 0, attempted ?? 0);
  return now - lastTouched >= STUCK_ARCHIVE_AGE_MS;
}

/** Locates the answer that owns an artifact so the retry can address it. */
export function findQuestionIdForArtifact(
  answers: unknown,
  artifactId: string
): string | null {
  if (!Array.isArray(answers)) return null;
  for (const answer of answers) {
    const questionId = (answer as { questionId?: unknown })?.questionId;
    const artifacts = (answer as { artifacts?: unknown })?.artifacts;
    if (typeof questionId !== 'string' || !Array.isArray(artifacts)) continue;
    if (artifacts.some((a) => (a as { id?: unknown })?.id === artifactId)) {
      return questionId;
    }
  }
  return null;
}

/** The delete target an archive entry belongs to: a kept scan page's sentinel, else its answer's question. */
export function targetQuestionIdFor(
  answers: unknown,
  artifactId: string
): string | null {
  return parsePaperPageArtifactId(artifactId)
    ? KEPT_PAGES_QUESTION_ID
    : findQuestionIdForArtifact(answers, artifactId);
}

/** The stored kind of one artifact; absent reads as audio. */
export function findArtifactKind(
  answers: unknown,
  artifactId: string
): string | null {
  if (!Array.isArray(answers)) return null;
  for (const answer of answers) {
    const artifacts = (answer as { artifacts?: unknown })?.artifacts;
    if (!Array.isArray(artifacts)) continue;
    const match = artifacts.find(
      (a) => (a as { id?: unknown })?.id === artifactId
    ) as { kind?: unknown } | undefined;
    if (match) return typeof match.kind === 'string' ? match.kind : null;
  }
  return null;
}

/** Index of the answer entry (one take) holding an artifact, or -1. */
export function findTakeEntryIndex(
  answers: unknown,
  artifactId: string
): number {
  if (!Array.isArray(answers)) return -1;
  return answers.findIndex((answer) => {
    const artifacts = (answer as { artifacts?: unknown })?.artifacts;
    return (
      Array.isArray(artifacts) &&
      artifacts.some((a) => (a as { id?: unknown })?.id === artifactId)
    );
  });
}

/** True when the take holding this artifact carries any whiteboard file. */
export function isWhiteboardTakeArtifact(
  answers: unknown,
  artifactId: string
): boolean {
  const index = findTakeEntryIndex(answers, artifactId);
  if (index < 0 || !Array.isArray(answers)) return false;
  const artifacts = (answers[index] as { artifacts?: unknown })?.artifacts;
  return (
    Array.isArray(artifacts) &&
    artifacts.some((a) => (a as { kind?: unknown })?.kind === 'whiteboard')
  );
}

export interface StragglerItem {
  /** `'handwriting'` for a paper answer crop, `'paper-page'` for a kept scan page; absent for a recording. */
  kind?: 'handwriting' | 'paper-page';
  /** Kept scan pages only: the page number the line names instead of a question. */
  page?: number;
  quizTitle: string;
  questionId: string;
  /** Roster name or `Pin{pin}` — resolved server-side, never a raw uid. */
  studentLabel: string;
  /** Archival gave up: this artifact will never appear in a later email. */
  permanent?: boolean;
  /** Why it failed, when the email can say: Drive not connected, or the upload never reached SpartBoard. */
  reason?: 'needs-drive' | 'never-uploaded';
}

/** Student-written text cut to a short id-like token before an email quotes it. */
export function safeMailToken(value: string, max: number): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, max);
}

/** Bounded list for one section of the email body. */
function stragglerLines(items: readonly StragglerItem[]): string[] {
  const listed = items.slice(0, MAX_LISTED_STRAGGLERS);
  const lines = listed.map(
    (i) =>
      `- ${i.quizTitle} — ${i.studentLabel}: ${
        i.kind === 'paper-page'
          ? `scanned page ${i.page ?? ''}`.trim()
          : `question ${i.questionId}`
      }`
  );
  const overflow = items.length - listed.length;
  if (overflow > 0) lines.push(`- ...and ${overflow} more`);
  return lines;
}

export function buildStragglerEmail(items: StragglerItem[]): {
  subject: string;
  text: string;
} {
  const needsDrive = items.filter(
    (i) => !i.permanent && i.reason === 'needs-drive'
  );
  const retrying = items.filter(
    (i) => !i.permanent && i.reason !== 'needs-drive'
  );
  const neverUploaded = items.filter(
    (i) => i.permanent && i.reason === 'never-uploaded'
  );
  const lost = items.filter(
    (i) => i.permanent && i.reason !== 'never-uploaded'
  );
  const paper = items.filter((i) => i.kind !== undefined).length;
  const noun =
    paper === 0
      ? 'student recordings'
      : paper === items.length
        ? 'paper answers'
        : 'student recordings and paper answers';
  const body: string[] = [
    `SpartBoard could not archive the following ${noun} to your Google Drive.`,
  ];
  if (needsDrive.length > 0) {
    body.push(
      '',
      'SpartBoard cannot reach your Google Drive. Reconnect Google Drive from the SpartBoard sidebar. These recordings will be saved to your Drive after you reconnect:',
      ...stragglerLines(needsDrive)
    );
  }
  if (retrying.length > 0) {
    body.push(
      '',
      'Still retrying — the students see these questions as not yet submitted:',
      ...stragglerLines(retrying)
    );
  }
  if (neverUploaded.length > 0) {
    body.push(
      '',
      "These recordings did not finish uploading from the student's device. They will be saved if the student opens the quiz again on the same device:",
      ...stragglerLines(neverUploaded)
    );
  }
  if (lost.length > 0) {
    body.push(
      '',
      `SpartBoard has stopped retrying these; the ${
        paper === items.length ? 'answers' : 'recordings'
      } could not be saved:`,
      ...stragglerLines(lost)
    );
  }
  if (retrying.length > 0 || lost.length > 0) {
    body.push(
      '',
      'If this persists, reconnect Google Drive from the SpartBoard sidebar.'
    );
  }
  const subjectNoun =
    paper === 0
      ? 'student recording'
      : paper === items.length
        ? 'paper answer'
        : 'student response';
  return {
    subject: `SpartBoard: ${items.length} ${subjectNoun}${
      items.length === 1 ? '' : 's'
    } could not be saved to Drive`,
    text: body.join('\n'),
  };
}

/** Settles pending takes of a response turned in over the window ago that never reached the archive, and sets the flag to what is still owed; returns the artifact ids it marked 'lost'. */
export async function settleUnarchivedPendingTakes(
  db: Firestore,
  ref: admin.firestore.DocumentReference,
  now: number
): Promise<string[]> {
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data) return [];
    const turnedInAt = turnedInAtMs(data);
    const orphans = pendingArtifactsWithoutArchive(data);
    const due = turnedInAt !== null && now - turnedInAt >= STUCK_ARCHIVE_AGE_MS;
    const ids = due ? orphans : [];
    const archive = {
      ...((data.artifactArchive ?? {}) as Record<string, ArchiveEntry>),
    };
    const entries: Record<string, ArchiveEntry> = {};
    for (const id of ids) {
      entries[id] = {
        archiveStatus: 'lost',
        archiveError: 'The upload never finished',
        lastAttemptAt: now,
      };
      archive[id] = entries[id];
    }
    // A take still inside its window keeps the flag on, so the sweep comes back to it.
    const stuck =
      computeHasStuckArchive(archive) || orphans.length > ids.length;
    if (ids.length === 0 && stuck === (data.hasStuckArchive === true))
      return [];
    tx.set(
      ref,
      {
        ...(ids.length ? { artifactArchive: entries } : {}),
        hasStuckArchive: stuck,
      },
      { merge: true }
    );
    return ids;
  });
}

export async function runSweepStuckQuizArchives(
  db: Firestore,
  deps: SweepDeps
): Promise<SweepSummary> {
  const now = deps.now();
  const summary: SweepSummary = {
    scanned: 0,
    retried: 0,
    recovered: 0,
    stillStuck: 0,
    lost: 0,
    cleanedUp: 0,
    deletesFinished: 0,
    mailQueued: 0,
  };

  const stragglersByTeacher = new Map<string, StragglerItem[]>();
  // Teachers whose Drive refused this run; their other held recordings would fail the same way.
  const noDriveTeachers = new Set<string>();
  const sessionCache = new Map<
    string,
    { teacherUid: string; quizTitle: string }
  >();

  // No new retry starts after this, so one slow take can't cost the run its mail step.
  const outOfTime = () => deps.now() - now >= SWEEP_WORK_BUDGET_MS;
  let cursor: admin.firestore.QueryDocumentSnapshot | null = null;
  while (summary.scanned < MAX_RESPONSES_PER_RUN && !outOfTime()) {
    let query = db
      .collectionGroup('responses')
      .where('hasStuckArchive', '==', true)
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(RESPONSE_PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const page = await query.get();
    if (page.empty) break;
    cursor = page.docs[page.docs.length - 1] ?? null;

    for (const docSnap of page.docs) {
      if (outOfTime()) break;
      // The index spans every `responses` subcollection; only quiz responses are ours.
      const segments = docSnap.ref.path.split('/');
      if (
        segments.length !== 4 ||
        segments[0] !== 'quiz_sessions' ||
        segments[2] !== 'responses'
      ) {
        continue;
      }
      summary.scanned++;
      const sessionId = segments[1];
      const data = docSnap.data() ?? {};
      const archive = (data.artifactArchive ?? {}) as Record<
        string,
        ArchiveEntry
      >;

      let session = sessionCache.get(sessionId);
      if (!session) {
        const sessionSnap = await db
          .collection('quiz_sessions')
          .doc(sessionId)
          .get();
        const sessionData = sessionSnap.data() ?? {};
        session = {
          teacherUid:
            typeof sessionData.teacherUid === 'string'
              ? sessionData.teacherUid
              : '',
          quizTitle:
            typeof sessionData.quizTitle === 'string'
              ? sessionData.quizTitle
              : 'Untitled quiz',
        };
        sessionCache.set(sessionId, session);
      }

      const studentUid =
        typeof data.studentUid === 'string' ? data.studentUid : '';
      const pin =
        typeof data.pin === 'string' ? safeMailToken(data.pin, 10) : '';
      // A whiteboard take's files are one line in the email, not one per file.
      const mailedTakes = new Set<number>();

      const queueStraggler = async (
        artifactId: string,
        questionId: string,
        permanent: boolean,
        reason?: StragglerItem['reason']
      ) => {
        if (!session.teacherUid) return;
        if (isWhiteboardTakeArtifact(data.answers, artifactId)) {
          const take = findTakeEntryIndex(data.answers, artifactId);
          if (mailedTakes.has(take)) return;
          mailedTakes.add(take);
        }
        const studentLabel = await deps.resolveStudentLabel(
          session.teacherUid,
          studentUid,
          pin
        );
        const list = stragglersByTeacher.get(session.teacherUid) ?? [];
        const page = parsePaperPageArtifactId(artifactId)?.page;
        const kind = page
          ? 'paper-page'
          : findArtifactKind(data.answers, artifactId);
        list.push({
          ...(kind === 'handwriting' || kind === 'paper-page' ? { kind } : {}),
          ...(page ? { page } : {}),
          quizTitle: session.quizTitle,
          questionId: safeMailToken(questionId, 64) || 'unknown',
          studentLabel,
          ...(permanent ? { permanent: true } : {}),
          ...(reason ? { reason } : {}),
        });
        stragglersByTeacher.set(session.teacherUid, list);
      };

      // A turned-in take whose upload never reached the archive has nothing for the retry below to find.
      let unarchived: string[] = [];
      if (
        pendingArtifactsWithoutArchive(data).length > 0 ||
        !computeHasStuckArchive(archive)
      ) {
        // One response that can't be settled must not cost the rest of the run.
        try {
          unarchived = await settleUnarchivedPendingTakes(db, docSnap.ref, now);
        } catch (error) {
          summary.stillStuck++;
          console.warn(
            'Settling pending takes failed',
            docSnap.ref.path,
            safeErr(error)
          );
          // Firestore will reject the same write every hour; stop re-queuing unless a real retry is still owed.
          if (
            (error as { code?: unknown })?.code === 3 &&
            !computeHasStuckArchive(archive)
          ) {
            await docSnap.ref
              .update({ hasStuckArchive: false })
              .catch(() => undefined);
          }
        }
      }
      for (const artifactId of unarchived) {
        summary.lost++;
        const questionId = findQuestionIdForArtifact(data.answers, artifactId);
        if (questionId)
          await queueStraggler(artifactId, questionId, true, 'never-uploaded');
      }

      for (const [artifactId, entry] of Object.entries(archive)) {
        if (outOfTime()) break;
        const target = { sessionId, responseKey: docSnap.id, artifactId };
        // A compliance delete owns this artifact; never re-archive it.
        if (isDeleteOwnedEntry(entry)) {
          if (!needsDeleteCompletion(entry, now)) continue;
          const questionId = targetQuestionIdFor(data.answers, artifactId);
          if (!questionId) continue;
          try {
            await deps.finishDelete({ ...target, questionId });
            summary.deletesFinished++;
          } catch {
            summary.stillStuck++;
          }
          continue;
        }
        // Second pass: archived to Drive, only the transit object is owed.
        if (
          entry?.storageCleanupPending === true &&
          entry.archiveStatus === 'archived'
        ) {
          const questionId = targetQuestionIdFor(data.answers, artifactId);
          if (!questionId) continue;
          try {
            await deps.cleanUpStorage({ ...target, questionId });
            summary.cleanedUp++;
          } catch {
            summary.stillStuck++;
          }
          continue;
        }
        if (!isStuckArchiveEntry(entry, now)) continue;
        const questionId = targetQuestionIdFor(data.answers, artifactId);
        if (!questionId) continue;
        if (
          typeof entry?.awaitingDriveSince === 'number' &&
          noDriveTeachers.has(session.teacherUid)
        ) {
          summary.stillStuck++;
          continue;
        }
        summary.retried++;
        try {
          await deps.archiveOne({ ...target, questionId });
          summary.recovered++;
        } catch (error) {
          // A terminal failure is mailed on this run and never swept again.
          const permanent = deps.isPermanentFailure(error);
          if (permanent) summary.lost++;
          else summary.stillStuck++;
          const noDrive = permanent ? null : deps.noDriveNotice?.(error);
          if (noDrive) noDriveTeachers.add(session.teacherUid);
          // A recording waiting on a Drive reconnect is mailed once, not on every retry.
          if (noDrive && !noDrive.firstNotice) continue;
          await queueStraggler(
            artifactId,
            questionId,
            permanent,
            noDrive ? 'needs-drive' : undefined
          );
        }
      }
    }

    if (page.size < RESPONSE_PAGE_SIZE) break;
  }

  // One /mail doc per affected teacher per run, never one per artifact.
  const runStamp = new Date(now).toISOString().slice(0, 13);
  for (const [teacherUid, items] of stragglersByTeacher) {
    const email = await deps.getTeacherEmail(teacherUid);
    if (!email) continue;
    await db
      .collection('mail')
      .doc(`quiz-archive-stuck-${teacherUid}-${runStamp}`)
      .set({ to: [email], message: buildStragglerEmail(items) });
    summary.mailQueued++;
  }

  return summary;
}

export const sweepStuckQuizArchives = onSchedule(
  {
    schedule: 'every 60 minutes',
    timeZone: 'America/Chicago',
    memory: '1GiB',
    timeoutSeconds: 540,
    secrets: QUIZ_MEDIA_ARCHIVE_SECRETS,
  },
  async () => {
    const db = admin.firestore();
    const archiveDeps = buildDefaultArchiveDeps();
    const orgMediaDeps = buildDefaultOrgMediaDeps();
    const summary = await runSweepStuckQuizArchives(db, {
      archiveOne: async (input) => {
        await archiveQuizArtifactCore(
          { ...input, callerUid: null },
          archiveDeps
        );
      },
      cleanUpStorage: (input) => retryStorageCleanup(input, archiveDeps),
      isPermanentFailure: isLostArchiveError,
      noDriveNotice: noDriveArchiveNotice,
      finishDelete: (input) => finishStuckMediaDelete(input, orgMediaDeps),
      getTeacherEmail: (teacherUid) =>
        provenGoogleEmailForUid(admin.auth(), teacherUid),
      resolveStudentLabel: async (teacherUid, studentUid, pin) => {
        const name = studentUid
          ? await archiveDeps
              .resolveStudentName(teacherUid, studentUid)
              .catch(() => null)
          : null;
        const full = name ? `${name.givenName} ${name.familyName}`.trim() : '';
        if (full) return full;
        return pin ? `Pin${pin}` : 'Unidentified student';
      },
      now: () => Date.now(),
    });
    console.log('[sweepStuckQuizArchives]', JSON.stringify(summary));
  }
);
