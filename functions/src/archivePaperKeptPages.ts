// Archives a scan's kept pages to Drive right after the import, so they don't wait for the daily sweep (K13 keeps the sweep as the retry).
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import type { Firestore } from 'firebase-admin/firestore';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { assertViewAsAllowed } from './viewAsGuard';
import {
  archiveQuizArtifactCore,
  buildDefaultArchiveDeps,
  QUIZ_MEDIA_ARCHIVE_SECRETS,
  type ArchiveArtifactRequest,
  type ArchiveResult,
} from './quizMediaArchive';
import { PAPER_PAGE_SCANS, paperPageNumberOf } from './paperWrittenTypes';
import { safeErr } from './safeLog';

const SCAN_ID_RE = /^[A-Za-z0-9-]{1,64}$/;
export const ARCHIVE_PAGES_BUDGET_MS = 60 * 1000;
export const ARCHIVE_PAGES_CONCURRENCY = 4;

export interface ArchiveKeptPagesSummary {
  attempted: number;
  archived: number;
}

export async function archiveKeptPagesForScan(
  db: Firestore,
  uid: string,
  data: unknown,
  archive: (input: ArchiveArtifactRequest) => Promise<ArchiveResult>,
  now: () => number = Date.now
): Promise<ArchiveKeptPagesSummary> {
  const scanId = (data as { scanId?: unknown } | null)?.scanId;
  if (typeof scanId !== 'string' || !SCAN_ID_RE.test(scanId)) {
    throw new HttpsError('invalid-argument', 'scanId is required.');
  }
  const seats: unknown = (
    await db
      .collection('users')
      .doc(uid)
      .collection(PAPER_PAGE_SCANS)
      .doc(scanId)
      .get()
  ).data()?.seats;
  const queue: ArchiveArtifactRequest[] = [];
  const seatTargets: unknown[] = Object.values(
    typeof seats === 'object' && seats !== null ? seats : {}
  );
  for (const target of seatTargets) {
    const t = target as { sessionId?: unknown; responseKey?: unknown };
    if (typeof t?.sessionId !== 'string' || typeof t.responseKey !== 'string')
      continue;
    const response = (
      await db
        .collection('quiz_sessions')
        .doc(t.sessionId)
        .collection('responses')
        .doc(t.responseKey)
        .get()
    ).data();
    const pages = Array.isArray(response?.paperPages)
      ? (response.paperPages as Array<Record<string, unknown>>)
      : [];
    const entries = (response?.artifactArchive ?? {}) as Record<
      string,
      Record<string, unknown> | undefined
    >;
    for (const p of pages) {
      const id = p?.id;
      if (typeof id !== 'string' || paperPageNumberOf(id) === null) continue;
      if (!String(p.storagePath).startsWith(`paper_pages/${uid}/${scanId}/`))
        continue;
      if (entries[id] !== undefined) continue;
      queue.push({
        sessionId: t.sessionId,
        responseKey: t.responseKey,
        questionId: '',
        artifactId: id,
      });
    }
  }

  const deadline = now() + ARCHIVE_PAGES_BUDGET_MS;
  const summary = { attempted: 0, archived: 0 };
  let noDrive = false;
  const worker = async () => {
    for (;;) {
      const next = queue.shift();
      if (!next || noDrive || now() >= deadline) return;
      summary.attempted++;
      try {
        const result = await archive(next);
        if (result.archiveStatus === 'archived') summary.archived++;
        else if (result.archiveStatus === 'awaiting-drive') noDrive = true;
      } catch (error) {
        console.error('[archivePaperKeptPages]', safeErr(error));
      }
    }
  };
  await Promise.all(
    Array.from({ length: ARCHIVE_PAGES_CONCURRENCY }, () => worker())
  );
  return summary;
}

export const archivePaperKeptPagesV1 = onCall(
  {
    memory: '512MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    secrets: QUIZ_MEDIA_ARCHIVE_SECRETS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Sign in required.');
    }
    const uid = request.auth.uid;
    const deps = buildDefaultArchiveDeps();
    return archiveKeptPagesForScan(
      admin.firestore(),
      uid,
      request.data,
      (input) => archiveQuizArtifactCore({ ...input, callerUid: uid }, deps)
    );
  }
);
