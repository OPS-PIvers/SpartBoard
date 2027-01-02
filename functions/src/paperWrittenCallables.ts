import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import type { Firestore, Transaction } from 'firebase-admin/firestore';
import './functionsInit';
import { withDistrictCaller } from './districtScope';
import { ALLOWED_ORIGINS } from './classlinkShared';
import {
  DRIVE_FILE_SCOPE,
  refreshGoogleAccessTokenForUid,
} from './googleOAuth';
import {
  QUIZ_MEDIA_GOOGLE_SECRETS,
  isGlobalFeatureGranted,
  isOwnPaperPagePath,
  parsePaperPageArtifactId,
} from './quizMediaArchive';
import { downloadDriveFileById } from './getQuizArtifactPlaybackUrl';
import {
  MAX_TRANSCRIPT_CHARS,
  blankAnswerFromTranscript,
  transcriptToHtml,
} from './paperTranscribe';
import { preparePaperPageCharge } from './paperHandwritingQuota';
import { parseJob } from './paperTranscriptionWorker';
import { studentMaySeeHandwriting } from './quizResultsVisibilityServer';
import {
  PAPER_KEPT_PAGES_FEATURE,
  PAPER_PAGES_STUDENT_VIEW_FEATURE,
  PAPER_WRITTEN_CROP_PREFIX,
  cleanBlanks,
  paperCropStoragePath,
  paperTranscriptionJobId,
  serverSeat,
  type GetPaperPageResponse,
  type PaperPrivateAnswer,
  type PaperTranscriptionJob,
} from './paperWrittenTypes';
import { assertViewAsAllowed } from './viewAsGuard';
import { studentTokenReachesSession } from './studentSessionGate';
import { safeErr } from './safeLog';
import {
  withoutAnswerVerdict,
  type AnswerVerdictFields,
} from './quizAnswerVerdict';
import { quizGradeDoc, quizGradeRef } from './quizGradeDocs';
import {
  rescoreClearedPaperResponse,
  SCORE_CLEARED_BY_NEW_SCAN,
} from './paperRescore';
import { jobsCollection, privateRefFor } from './paperTranscriptionRefs';

export const MAX_CROP_BYTES = 3 * 1024 * 1024;

export type CropMimeType = 'image/webp' | 'image/png';

export type CropUnavailableReason =
  'no-crop' | 'missing' | 'archiving' | 'deleted' | 'failed' | 'too-large';

export type CropResult =
  | {
      status: 'ready';
      mimeType: CropMimeType;
      data: string;
      source: 'storage' | 'drive';
    }
  | { status: 'not-available'; reason: CropUnavailableReason };

type StoredImageResult =
  | Extract<CropResult, { status: 'ready' }>
  | {
      status: 'not-available';
      reason: Exclude<CropUnavailableReason, 'no-crop'>;
    };

export interface Caller {
  uid: string;
  anonymous: boolean;
  studentRole: boolean;
  email?: string | null;
  claims?: Record<string, unknown>;
}

export interface StoredObject {
  data: Buffer;
  contentType?: string;
}

export interface PaperWrittenDeps {
  db: Firestore;
  now: () => number;
  readObject: (storagePath: string) => Promise<StoredObject | null>;
  statObject: (
    storagePath: string
  ) => Promise<{ contentType?: string; size: number } | null>;
  getAccessToken: (uid: string) => Promise<string>;
  downloadDriveFile: (accessToken: string, fileId: string) => Promise<Buffer>;
  isKeptPagesGranted?: (caller: Caller) => Promise<boolean>;
  isStudentPagesGranted?: (teacherUid: string) => Promise<boolean>;
}

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec =>
  !!v && typeof v === 'object' && !Array.isArray(v);

const cropMime = (contentType: unknown): CropMimeType =>
  contentType === 'image/png' ? 'image/png' : 'image/webp';

function readId(data: Rec, key: string, max = 300): string {
  const v = data[key];
  if (typeof v !== 'string' || !v || v.length > max || v.includes('/')) {
    throw new HttpsError('invalid-argument', `${key} is required.`);
  }
  return v;
}

interface AnswerTarget {
  sessionId: string;
  responseKey: string;
  questionId: string;
}

function parseTarget(raw: unknown): AnswerTarget {
  const data = isRec(raw) ? raw : {};
  return {
    sessionId: readId(data, 'sessionId', 200),
    responseKey: readId(data, 'responseKey'),
    questionId: readId(data, 'questionId', 200),
  };
}

function reachesSession(
  caller: Caller,
  sessionId: string,
  session: Rec | undefined,
  now: number
): boolean {
  return studentTokenReachesSession(
    caller.claims ?? { studentRole: caller.studentRole },
    sessionId,
    session ?? {},
    now
  );
}

function requireCaller(caller: Caller | null): Caller {
  if (!caller) throw new HttpsError('unauthenticated', 'Sign in required.');
  return caller;
}

function requireTeacherCaller(caller: Caller | null): Caller {
  const c = requireCaller(caller);
  if (c.anonymous || c.studentRole) {
    throw new HttpsError('permission-denied', 'Teachers only.');
  }
  return c;
}

export function isTeacherCropPath(storagePath: string, uid: string): boolean {
  const parts = storagePath.split('/');
  return (
    parts.length === 5 &&
    parts[0] === PAPER_WRITTEN_CROP_PREFIX &&
    parts[1] === uid &&
    parts.every((p) => p.length > 0 && p !== '.' && p !== '..')
  );
}

function answersOf(response: Rec | undefined): Rec[] {
  return Array.isArray(response?.answers)
    ? (response.answers as unknown[]).filter(isRec)
    : [];
}

function handwritingArtifactOf(answer: Rec | undefined): Rec | null {
  const list = Array.isArray(answer?.artifacts)
    ? (answer.artifacts as unknown[]).filter(isRec)
    : [];
  return list.find((a) => a.kind === 'handwriting') ?? null;
}

function isPaperWritten(answer: Rec): boolean {
  return (
    typeof answer.paperScanId === 'string' ||
    handwritingArtifactOf(answer) !== null
  );
}

function seatOf(...candidates: unknown[]): number {
  const seat = serverSeat(...candidates);
  if (seat === null) {
    throw new HttpsError('failed-precondition', 'This answer has no seat.');
  }
  return seat;
}

function sessionRefOf(db: Firestore, sessionId: string) {
  return db.collection('quiz_sessions').doc(sessionId);
}

function responseRefOf(db: Firestore, t: AnswerTarget) {
  return sessionRefOf(db, t.sessionId)
    .collection('responses')
    .doc(t.responseKey);
}

async function requireSessionTeacher(
  db: Firestore,
  sessionId: string,
  uid: string
): Promise<Rec> {
  const snap = await sessionRefOf(db, sessionId).get();
  const session = snap.data();
  if (!snap.exists || session?.teacherUid !== uid) {
    throw new HttpsError(
      'permission-denied',
      'Only the teacher who imported these answers can change them.'
    );
  }
  return session ?? {};
}

async function liveSessionOf(
  tx: Transaction,
  db: Firestore,
  t: AnswerTarget,
  fallback: Rec
): Promise<Rec> {
  return (await tx.get(sessionRefOf(db, t.sessionId))).data() ?? fallback;
}

function setGradeDoc(
  tx: Transaction,
  db: Firestore,
  t: AnswerTarget,
  response: Rec,
  session: Rec,
  now: number
): void {
  tx.set(
    quizGradeRef(sessionRefOf(db, t.sessionId), t.responseKey),
    quizGradeDoc(response, session.scoreVisibility, now)
  );
}

const MAX_BUBBLE_ANSWER_CHARS = 2000;

export interface SetPaperBubbleResult {
  answer: string;
}

export async function handleSetPaperBubbleAnswer(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<SetPaperBubbleResult> {
  const caller = requireTeacherCaller(rawCaller);
  const target = parseTarget(raw);
  const data = raw as Rec;
  if (typeof data.answer !== 'string') {
    throw new HttpsError('invalid-argument', 'answer is required.');
  }
  if (data.answer.length > MAX_BUBBLE_ANSWER_CHARS) {
    throw new HttpsError('invalid-argument', 'This answer is too long.');
  }
  const text = data.answer;
  const session = await requireSessionTeacher(
    deps.db,
    target.sessionId,
    caller.uid
  );
  const responseRef = responseRefOf(deps.db, target);
  return deps.db.runTransaction(async (tx) => {
    const [responseSnap, liveSession] = await Promise.all([
      tx.get(responseRef),
      liveSessionOf(tx, deps.db, target, session),
    ]);
    const response = responseSnap.data();
    if (!response) {
      throw new HttpsError('not-found', 'Quiz response not found.');
    }
    if (typeof response.paperBatchId !== 'string') {
      throw new HttpsError(
        'failed-precondition',
        'Only scanned paper answers can be changed here.'
      );
    }
    const answers = answersOf(response);
    const index = answers.findIndex((a) => a.questionId === target.questionId);
    if (index < 0 || isPaperWritten(answers[index])) {
      throw new HttpsError(
        'failed-precondition',
        'Only bubbled paper answers can be changed here.'
      );
    }
    const rest: Rec = withoutAnswerVerdict(
      answers[index] as Rec & AnswerVerdictFields
    );
    delete rest.unresponded;
    const next = text
      ? { ...rest, answer: text, paperBubbleEditedAt: deps.now() }
      : {
          ...rest,
          answer: '',
          unresponded: 'passed',
          paperBubbleEditedAt: deps.now(),
        };
    const nextAnswers = answers.map((a, i) => (i === index ? next : a));
    tx.update(responseRef, { answers: nextAnswers });
    if (typeof answers[index].isCorrect === 'boolean')
      setGradeDoc(
        tx,
        deps.db,
        target,
        { ...response, answers: nextAnswers },
        liveSession,
        deps.now()
      );
    return { answer: text };
  });
}

async function cropFromStorage(
  deps: PaperWrittenDeps,
  storagePath: string
): Promise<StoredImageResult | null> {
  const object = await deps.readObject(storagePath);
  if (!object) return null;
  if (object.data.byteLength > MAX_CROP_BYTES) {
    return { status: 'not-available', reason: 'too-large' };
  }
  return {
    status: 'ready',
    mimeType: cropMime(object.contentType),
    data: object.data.toString('base64'),
    source: 'storage',
  };
}

const missing: StoredImageResult = {
  status: 'not-available',
  reason: 'missing',
};

async function cropForArtifact(
  deps: PaperWrittenDeps,
  teacherUid: string,
  response: Rec,
  artifact: Rec
): Promise<CropResult> {
  const storagePath = artifact.storagePath;
  if (
    typeof storagePath !== 'string' ||
    !isTeacherCropPath(storagePath, teacherUid)
  ) {
    return { status: 'not-available', reason: 'no-crop' };
  }
  return storedImage(deps, teacherUid, response, artifact, storagePath);
}

export async function storedImage(
  deps: PaperWrittenDeps,
  teacherUid: string,
  response: Rec,
  artifact: Rec,
  storagePath: string
): Promise<StoredImageResult> {
  const archive = isRec(response.artifactArchive)
    ? response.artifactArchive
    : {};
  const rawEntry =
    typeof artifact.id === 'string' ? archive[artifact.id] : undefined;
  const entry: Rec | undefined = isRec(rawEntry) ? rawEntry : undefined;
  const archiveStatus = entry?.archiveStatus;
  if (
    archiveStatus === 'deleting' ||
    archiveStatus === 'deleted' ||
    archiveStatus === 'delete-failed'
  ) {
    return { status: 'not-available', reason: 'deleted' };
  }
  const stored = await cropFromStorage(deps, storagePath);
  if (stored) return stored;
  if (archiveStatus === 'failed' || archiveStatus === 'lost') {
    return { status: 'not-available', reason: 'failed' };
  }
  if (archiveStatus === 'syncing') {
    return { status: 'not-available', reason: 'archiving' };
  }
  if (archiveStatus !== 'archived' || typeof entry?.driveFileId !== 'string') {
    return missing;
  }
  if (
    typeof entry.sourcePath === 'string' &&
    entry.sourcePath !== storagePath
  ) {
    return missing;
  }
  let bytes: Buffer;
  try {
    const token = await deps.getAccessToken(teacherUid);
    bytes = await deps.downloadDriveFile(token, entry.driveFileId);
  } catch (error) {
    console.error(
      '[paperWrittenCallables] Drive crop fetch failed',
      safeErr(error)
    );
    throw new HttpsError('unavailable', 'Could not load this answer image.');
  }
  if (bytes.byteLength > MAX_CROP_BYTES) {
    return { status: 'not-available', reason: 'too-large' };
  }
  return {
    status: 'ready',
    mimeType: cropMime(artifact.mimeType),
    data: bytes.toString('base64'),
    source: 'drive',
  };
}

const MAX_PAGE_NUMBER = 63;

function isGradedScanPage(response: Rec, artifactId: string): boolean {
  const scans = new Set<string>();
  for (const a of Array.isArray(response.answers) ? response.answers : []) {
    if (isRec(a) && typeof a.paperScanId === 'string') scans.add(a.paperScanId);
  }
  if (scans.size === 0) return true;
  const scan = parsePaperPageArtifactId(artifactId)?.scanId;
  return scans.size === 1 && !!scan && scans.has(scan);
}

export async function handleGetPaperPage(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<GetPaperPageResponse> {
  const caller = requireCaller(rawCaller);
  const data = isRec(raw) ? raw : {};
  const sessionId = readId(data, 'sessionId', 200);
  const responseKey = readId(data, 'responseKey');
  const page = data.page;
  if (
    typeof page !== 'number' ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > MAX_PAGE_NUMBER
  ) {
    throw new HttpsError('invalid-argument', 'page is required.');
  }
  const sessionSnap = await sessionRefOf(deps.db, sessionId).get();
  const session = sessionSnap.data();
  const teacherUid =
    typeof session?.teacherUid === 'string' ? session.teacherUid : '';
  const isTeacher =
    !!teacherUid &&
    teacherUid === caller.uid &&
    !caller.anonymous &&
    !caller.studentRole;
  const response = teacherUid
    ? (
        await responseRefOf(deps.db, {
          sessionId,
          responseKey,
          questionId: '',
        }).get()
      ).data()
    : undefined;
  if (isTeacher) {
    if (!(await deps.isKeptPagesGranted?.(caller))) {
      throw new HttpsError(
        'permission-denied',
        'Kept pages are not enabled for this account.'
      );
    }
  } else if (
    !teacherUid ||
    !response ||
    typeof response.studentUid !== 'string' ||
    response.studentUid !== caller.uid ||
    !reachesSession(caller, sessionId, session, deps.now()) ||
    !studentMaySeeHandwriting(session, response, deps.now()) ||
    !(await deps.isStudentPagesGranted?.(teacherUid))
  ) {
    throw new HttpsError(
      'permission-denied',
      'This page is not available to you.'
    );
  }
  if (!response) throw new HttpsError('not-found', 'Quiz response not found.');
  const pages = Array.isArray(response.paperPages)
    ? (response.paperPages as unknown[]).filter(isRec)
    : [];
  const artifact = pages.find(
    (a) =>
      a.kind === 'paper-page' &&
      typeof a.id === 'string' &&
      parsePaperPageArtifactId(a.id)?.page === page
  );
  const storagePath = artifact?.storagePath;
  if (
    !artifact ||
    typeof artifact.id !== 'string' ||
    typeof storagePath !== 'string' ||
    !(await isOwnPaperPagePath(deps.db, {
      teacherUid,
      sessionId,
      responseKey,
      artifactId: artifact.id,
      storagePath,
    }))
  ) {
    return { status: 'not-available', reason: 'no-page' };
  }
  if (!isTeacher && !isGradedScanPage(response, artifact.id)) {
    return { status: 'not-available', reason: 'no-page' };
  }
  return storedImage(deps, teacherUid, response, artifact, storagePath);
}

export async function handleGetPaperWrittenCrop(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<CropResult> {
  const caller = requireCaller(rawCaller);
  const data = isRec(raw) ? raw : {};

  if (typeof data.storagePath === 'string') {
    if (caller.anonymous || caller.studentRole) {
      throw new HttpsError('permission-denied', 'Teachers only.');
    }
    if (!isTeacherCropPath(data.storagePath, caller.uid)) {
      throw new HttpsError('permission-denied', 'Not your answer image.');
    }
    return (await cropFromStorage(deps, data.storagePath)) ?? missing;
  }

  const target = parseTarget(data);
  const scan = data.scan ?? 'current';
  if (scan !== 'current' && scan !== 'newer') {
    throw new HttpsError('invalid-argument', 'Unknown scan.');
  }
  const sessionSnap = await sessionRefOf(deps.db, target.sessionId).get();
  if (!sessionSnap.exists) {
    throw new HttpsError('not-found', 'Quiz session not found.');
  }
  const session = sessionSnap.data() ?? {};
  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : '';
  const responseRef = responseRefOf(deps.db, target);
  const responseSnap = await responseRef.get();
  const response = responseSnap.data();
  const isTeacher = !!teacherUid && teacherUid === caller.uid;

  if (!isTeacher) {
    if (
      !response ||
      typeof response.studentUid !== 'string' ||
      response.studentUid !== caller.uid ||
      !reachesSession(caller, target.sessionId, session, deps.now()) ||
      scan !== 'current' ||
      !studentMaySeeHandwriting(session, response, deps.now())
    ) {
      throw new HttpsError(
        'permission-denied',
        'This answer image is not available to you.'
      );
    }
  }
  if (!response) throw new HttpsError('not-found', 'Quiz response not found.');

  const answer = answersOf(response).find(
    (a) => a.questionId === target.questionId
  );
  if (scan === 'newer') {
    const priv = (
      await privateRefFor(responseRef, target.questionId).get()
    ).data();
    const newer = isRec(priv?.newerScan) ? priv.newerScan : null;
    if (
      !newer ||
      typeof newer.scanId !== 'string' ||
      !newer.scanId ||
      newer.scanId.includes('/')
    ) {
      return { status: 'not-available', reason: 'no-crop' };
    }
    const path = paperCropStoragePath(
      teacherUid,
      newer.scanId,
      seatOf(
        newer.seat,
        priv?.seat,
        response.paperSeat,
        response.paperWrittenSeat
      ),
      target.questionId
    );
    return (await cropFromStorage(deps, path)) ?? missing;
  }

  const artifact = handwritingArtifactOf(answer);
  if (!artifact) return { status: 'not-available', reason: 'no-crop' };
  const priv = (
    await privateRefFor(responseRef, target.questionId).get()
  ).data();
  const seat = serverSeat(
    priv?.seat,
    response.paperSeat,
    response.paperWrittenSeat
  );
  if (
    typeof priv?.scanId !== 'string' ||
    typeof seat !== 'number' ||
    artifact.id !== `hw_${priv.scanId}_${target.questionId}` ||
    artifact.storagePath !==
      paperCropStoragePath(teacherUid, priv.scanId, seat, target.questionId)
  ) {
    return { status: 'not-available', reason: 'no-crop' };
  }
  return cropForArtifact(deps, teacherUid, response, artifact);
}

interface LatestJob {
  id: string;
  attempt: number;
}

async function findLatestPageJob(
  db: Firestore,
  uid: string,
  scanId: string,
  seat: number,
  page: number
): Promise<LatestJob | null> {
  const prefix = `${scanId}_${seat}_${page}_`;
  const snap = await jobsCollection(db, uid)
    .where('scanId', '==', scanId)
    .get();
  let latest: LatestJob | null = null;
  for (const doc of snap.docs) {
    if (!doc.id.startsWith(prefix)) continue;
    const attempt = Number(doc.id.slice(prefix.length));
    if (!Number.isInteger(attempt) || attempt < 0) continue;
    if (!latest || attempt > latest.attempt) latest = { id: doc.id, attempt };
  }
  return latest;
}

async function findBoxJob(
  db: Firestore,
  uid: string,
  scanId: string,
  seat: number | null,
  responseKey: string,
  questionId: string
): Promise<{ page: number; blanks?: number } | null> {
  const snap = await jobsCollection(db, uid)
    .where('scanId', '==', scanId)
    .get();
  for (const doc of snap.docs) {
    if (seat !== null && !doc.id.startsWith(`${scanId}_${seat}_`)) continue;
    const job = parseJob(doc.data());
    if (!job || job.responseKey !== responseKey) continue;
    const box = job.boxes.find((b) => b.questionId === questionId);
    if (box) return { page: job.page, blanks: box.blanks };
  }
  return null;
}

async function queueBoxJob(
  tx: Transaction,
  db: Firestore,
  uid: string,
  latest: LatestJob | null,
  job: {
    sessionId: string;
    responseKey: string;
    scanId: string;
    seat: number;
    page: number;
    box: { questionId: string; storagePath: string; blanks?: number };
  },
  now: number
): Promise<{ write: () => void; jobId: string }> {
  const attempt = latest ? latest.attempt + 1 : 0;
  const jobId = paperTranscriptionJobId(
    job.scanId,
    job.seat,
    job.page,
    attempt
  );
  const nextRef = jobsCollection(db, uid).doc(jobId);
  const latestRef = latest ? jobsCollection(db, uid).doc(latest.id) : null;
  const [nextSnap, latestSnap] = await Promise.all([
    tx.get(nextRef),
    latestRef ? tx.get(latestRef) : Promise.resolve(null),
  ]);
  if (nextSnap.exists) {
    throw new HttpsError('aborted', 'This page changed. Try again.');
  }
  const prev = latestSnap ? parseJob(latestSnap.data()) : null;
  const leaseLive =
    prev?.status === 'running' &&
    typeof prev.leaseUntil === 'number' &&
    prev.leaseUntil > now;
  if (leaseLive) {
    throw new HttpsError(
      'aborted',
      'This page is being transcribed right now. Try again in a minute.'
    );
  }
  const open =
    prev &&
    (prev.status === 'queued' ||
      prev.status === 'running' ||
      prev.status === 'failed' ||
      prev.status === 'over-quota');
  const carried = open
    ? prev.boxes.filter((b) => b.questionId !== job.box.questionId)
    : [];
  const stuckCharge =
    latestRef && prev?.status === 'running' && prev.charged
      ? await preparePaperPageCharge(tx, db, {
          uid,
          jobRef: latestRef,
          nowMs: now,
        })
      : null;
  const fresh: PaperTranscriptionJob = {
    sessionId: job.sessionId,
    responseKey: job.responseKey,
    scanId: job.scanId,
    page: job.page,
    boxes: [...carried, job.box],
    status: 'queued',
    attempt,
    charged: false,
    createdAt: now,
    updatedAt: now,
  };
  return {
    jobId,
    write: () => {
      stuckCharge?.release();
      tx.create(nextRef, fresh);
      if (open && latestRef) {
        tx.update(latestRef, {
          status: 'superseded',
          supersededBy: jobId,
          updatedAt: now,
        });
      }
    },
  };
}

function withoutSnapshot(grade: Rec, snapshot?: string): Rec {
  const next: Rec = { ...grade };
  delete next.annotations;
  delete next.annotationUnit;
  if (snapshot === undefined) delete next.gradingSnapshot;
  else next.gradingSnapshot = snapshot;
  return next;
}

export interface UpdateTranscriptResult {
  answer: string;
  snapshotRewritten: boolean;
}

export async function handleUpdatePaperTranscript(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<UpdateTranscriptResult> {
  const caller = requireTeacherCaller(rawCaller);
  const target = parseTarget(raw);
  const data = raw as Rec;
  if (typeof data.text !== 'string') {
    throw new HttpsError('invalid-argument', 'text is required.');
  }
  if (data.text.length > MAX_TRANSCRIPT_CHARS) {
    throw new HttpsError('invalid-argument', 'This transcript is too long.');
  }
  const expectedScanId =
    typeof data.expectedScanId === 'string' ? data.expectedScanId : undefined;
  const confirm = data.confirmSnapshotRewrite === true;

  const session = await requireSessionTeacher(
    deps.db,
    target.sessionId,
    caller.uid
  );
  const responseRef = responseRefOf(deps.db, target);
  const privateRef = privateRefFor(responseRef, target.questionId);
  const now = deps.now();
  const storedAnswer = answersOf((await responseRef.get()).data()).find(
    (a) => a.questionId === target.questionId
  );
  const scanOfAnswer = storedAnswer?.paperScanId;
  const storedText =
    typeof storedAnswer?.answer === 'string' ? storedAnswer.answer : '';
  const jobBlanks =
    typeof scanOfAnswer === 'string' && scanOfAnswer
      ? (
          await findBoxJob(
            deps.db,
            caller.uid,
            scanOfAnswer,
            null,
            target.responseKey,
            target.questionId
          )
        )?.blanks
      : undefined;
  const blanks =
    jobBlanks ??
    (storedText.includes('\u001F')
      ? storedText.split('\u001F').length
      : undefined);
  const html = blanks
    ? blankAnswerFromTranscript(data.text.split('\u001F').join('\n'), blanks)
    : transcriptToHtml(data.text);

  const result = await deps.db.runTransaction(async (tx) => {
    const [responseSnap, privateSnap, liveSession] = await Promise.all([
      tx.get(responseRef),
      tx.get(privateRef),
      liveSessionOf(tx, deps.db, target, session),
    ]);
    const response = responseSnap.data();
    if (!response) {
      throw new HttpsError('not-found', 'Quiz response not found.');
    }
    const answers = answersOf(response);
    const index = answers.findIndex((a) => a.questionId === target.questionId);
    if (index < 0 || !isPaperWritten(answers[index])) {
      throw new HttpsError(
        'failed-precondition',
        'Only handwritten paper answers can be edited here.'
      );
    }
    const scanId = answers[index].paperScanId;
    if (expectedScanId !== undefined && scanId !== expectedScanId) {
      throw new HttpsError('aborted', 'A newer scan replaced this answer.');
    }
    const grading = isRec(response.grading) ? response.grading : {};
    const grade = grading[target.questionId];
    const hasSnapshot =
      isRec(grade) && typeof grade.gradingSnapshot === 'string';
    if (hasSnapshot && !confirm) {
      throw new HttpsError(
        'failed-precondition',
        'Editing replaces the graded text and removes its highlights.',
        { reason: 'confirm-snapshot-rewrite' }
      );
    }

    const nextAnswers = answers.map((a, i) =>
      i === index ? { ...a, answer: html, paperTranscript: 'done' } : a
    );
    const responsePatch = {
      answers: nextAnswers,
      ...(hasSnapshot
        ? {
            grading: {
              ...grading,
              [target.questionId]: withoutSnapshot(grade, html),
            },
          }
        : {}),
    };
    tx.update(responseRef, responsePatch);
    if (hasSnapshot)
      setGradeDoc(
        tx,
        deps.db,
        target,
        { ...response, ...responsePatch },
        liveSession,
        now
      );
    const prev = privateSnap.data() ?? {};
    tx.set(privateRef, {
      ...prev,
      scanId: typeof prev.scanId === 'string' ? prev.scanId : (scanId ?? ''),
      status: 'done',
      attempts: typeof prev.attempts === 'number' ? prev.attempts : 0,
      charged: prev.charged === true,
      editedBy: caller.uid,
      editedAt: now,
      updatedAt: now,
    });
    return { answer: html, snapshotRewritten: hasSnapshot };
  });
  await rescoreClearedPaperResponse(deps, target.sessionId, target.responseKey);
  return result;
}

export interface ApplyNewerScanResult {
  scanId: string;
  paperTranscript: 'pending' | 'blank';
  jobId: string;
}

export async function handleApplyPaperNewerScan(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<ApplyNewerScanResult> {
  const caller = requireTeacherCaller(rawCaller);
  const target = parseTarget(raw);
  const session = await requireSessionTeacher(
    deps.db,
    target.sessionId,
    caller.uid
  );
  const responseRef = responseRefOf(deps.db, target);
  const privateRef = privateRefFor(responseRef, target.questionId);

  const [responseSnap, privateSnap] = await Promise.all([
    responseRef.get(),
    privateRef.get(),
  ]);
  const newer = isRec(privateSnap.data()?.newerScan)
    ? (privateSnap.data()?.newerScan as Rec)
    : null;
  if (
    !newer ||
    typeof newer.scanId !== 'string' ||
    !newer.scanId ||
    newer.scanId.includes('/') ||
    typeof newer.page !== 'number' ||
    (newer.state !== 'ink' && newer.state !== 'blank')
  ) {
    throw new HttpsError('failed-precondition', 'There is no newer scan.');
  }
  const newScanId = newer.scanId;
  const page = newer.page;
  const state = newer.state;
  const response = responseSnap.data();
  const seat = seatOf(
    newer.seat,
    response?.paperSeat,
    response?.paperWrittenSeat
  );
  const storagePath = paperCropStoragePath(
    caller.uid,
    newScanId,
    seat,
    target.questionId
  );
  const stat = await deps.statObject(storagePath);
  if (!stat) {
    throw new HttpsError(
      'failed-precondition',
      'The newer scan of this answer is no longer available.'
    );
  }
  const oldScanId = answersOf(response).find(
    (a) => a.questionId === target.questionId
  )?.paperScanId;
  const blanks =
    cleanBlanks(newer.blanks) ??
    (typeof oldScanId === 'string' && oldScanId
      ? (
          await findBoxJob(
            deps.db,
            caller.uid,
            oldScanId,
            null,
            target.responseKey,
            target.questionId
          )
        )?.blanks
      : undefined);
  const latest = await findLatestPageJob(
    deps.db,
    caller.uid,
    newScanId,
    seat,
    page
  );
  const now = deps.now();
  const transcript: 'pending' | 'blank' =
    state === 'blank' ? 'blank' : 'pending';

  return deps.db.runTransaction(async (tx) => {
    const [fresh, freshPrivate, liveSession] = await Promise.all([
      tx.get(responseRef),
      tx.get(privateRef),
      liveSessionOf(tx, deps.db, target, session),
    ]);
    const freshNewer = freshPrivate.data()?.newerScan as Rec | undefined;
    if (freshNewer?.scanId !== newScanId) {
      throw new HttpsError('aborted', 'This answer changed. Try again.');
    }
    const data = fresh.data();
    const answers = answersOf(data);
    const index = answers.findIndex((a) => a.questionId === target.questionId);
    if (index < 0 || !isPaperWritten(answers[index])) {
      throw new HttpsError(
        'failed-precondition',
        'Only handwritten paper answers can use a new scan.'
      );
    }
    const queued = await queueBoxJob(
      tx,
      deps.db,
      caller.uid,
      latest,
      {
        sessionId: target.sessionId,
        responseKey: target.responseKey,
        scanId: newScanId,
        seat,
        page,
        box: {
          questionId: target.questionId,
          storagePath,
          ...(blanks ? { blanks } : {}),
        },
      },
      now
    );

    const old = answers[index];
    const otherArtifacts = Array.isArray(old.artifacts)
      ? (old.artifacts as unknown[]).filter(
          (a) => isRec(a) && a.kind !== 'handwriting'
        )
      : [];
    const clearsMark = !!blanks;
    const nextAnswers = answers.map((a, i) =>
      i === index
        ? {
            ...(clearsMark ? withoutAnswerVerdict(a) : a),
            answer: '',
            answeredAt: now,
            paperScanId: newScanId,
            paperTranscript: transcript,
            artifacts: [
              {
                id: `hw_${newScanId}_${target.questionId}`,
                slot: 'primary',
                kind: 'handwriting',
                storagePath,
                mimeType: cropMime(stat.contentType),
                uploadState: 'uploaded',
                ...(isRec(newer.cropSize) ? newer.cropSize : {}),
              },
              ...otherArtifacts,
            ],
          }
        : a
    );
    const grading = isRec(data?.grading) ? data.grading : {};
    const grade = grading[target.questionId];
    const otherGrades = { ...grading };
    delete otherGrades[target.questionId];
    const staleScore =
      clearsMark &&
      (typeof data?.score === 'number' || isRec(data?.scorePoints));
    const responsePatch = {
      answers: nextAnswers,
      ...(staleScore
        ? {
            score: null,
            scorePoints: null,
            scoreClearedBy: SCORE_CLEARED_BY_NEW_SCAN,
          }
        : {}),
      ...(isRec(grade)
        ? {
            grading: clearsMark
              ? otherGrades
              : {
                  ...grading,
                  [target.questionId]: withoutSnapshot(grade),
                },
          }
        : {}),
    };
    tx.update(responseRef, responsePatch);
    if (
      isRec(grade) ||
      staleScore ||
      (clearsMark && typeof old.isCorrect === 'boolean')
    )
      setGradeDoc(
        tx,
        deps.db,
        target,
        { ...data, ...responsePatch },
        liveSession,
        now
      );
    const privateDoc: PaperPrivateAnswer = {
      scanId: newScanId,
      seat,
      status: transcript,
      attempts: 0,
      charged: false,
      updatedAt: now,
    };
    tx.set(privateRef, privateDoc as unknown as Rec);
    queued.write();
    return {
      scanId: newScanId,
      paperTranscript: transcript,
      jobId: queued.jobId,
    };
  });
}

export async function handleTranscribePaperBlank(
  deps: PaperWrittenDeps,
  rawCaller: Caller | null,
  raw: unknown
): Promise<{ jobId: string }> {
  const caller = requireTeacherCaller(rawCaller);
  const target = parseTarget(raw);
  await requireSessionTeacher(deps.db, target.sessionId, caller.uid);
  const responseRef = responseRefOf(deps.db, target);
  const privateRef = privateRefFor(responseRef, target.questionId);

  const response = (await responseRef.get()).data();
  const answer = answersOf(response).find(
    (a) => a.questionId === target.questionId
  );
  const scanId = answer?.paperScanId;
  const artifact = handwritingArtifactOf(answer);
  const storagePath = artifact?.storagePath;
  if (
    typeof scanId !== 'string' ||
    typeof storagePath !== 'string' ||
    !isTeacherCropPath(storagePath, caller.uid)
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Only handwritten paper answers can be transcribed.'
    );
  }
  const privateSeat: unknown = (await privateRef.get()).data()?.seat;
  const seat = seatOf(
    privateSeat,
    response?.paperSeat,
    response?.paperWrittenSeat
  );
  if (
    storagePath !==
    paperCropStoragePath(caller.uid, scanId, seat, target.questionId)
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Only handwritten paper answers can be transcribed.'
    );
  }
  const boxJob = await findBoxJob(
    deps.db,
    caller.uid,
    scanId,
    seat,
    target.responseKey,
    target.questionId
  );
  if (boxJob === null) {
    throw new HttpsError(
      'failed-precondition',
      'Could not find the page this answer was scanned on.'
    );
  }
  const { page, blanks } = boxJob;
  const latest = await findLatestPageJob(
    deps.db,
    caller.uid,
    scanId,
    seat,
    page
  );
  const now = deps.now();

  return deps.db.runTransaction(async (tx) => {
    const [fresh, freshPrivate] = await Promise.all([
      tx.get(responseRef),
      tx.get(privateRef),
    ]);
    const answers = answersOf(fresh.data());
    const index = answers.findIndex((a) => a.questionId === target.questionId);
    const prev = freshPrivate.data();
    if (
      index < 0 ||
      answers[index].paperScanId !== scanId ||
      prev?.status !== 'blank' ||
      (prev.scanId !== undefined && prev.scanId !== scanId)
    ) {
      throw new HttpsError(
        'failed-precondition',
        'This answer is not marked blank.'
      );
    }
    const queued = await queueBoxJob(
      tx,
      deps.db,
      caller.uid,
      latest,
      {
        sessionId: target.sessionId,
        responseKey: target.responseKey,
        scanId,
        seat,
        page,
        box: {
          questionId: target.questionId,
          storagePath,
          ...(blanks ? { blanks } : {}),
        },
      },
      now
    );
    tx.update(responseRef, {
      answers: answers.map((a, i) =>
        i === index ? { ...a, paperTranscript: 'pending' } : a
      ),
    });
    tx.set(privateRef, { ...prev, status: 'pending', updatedAt: now });
    queued.write();
    return { jobId: queued.jobId };
  });
}

export function buildDefaultPaperWrittenDeps(): PaperWrittenDeps {
  const bucket = () => admin.storage().bucket();
  return {
    db: admin.firestore(),
    now: () => Date.now(),
    readObject: async (storagePath) => {
      const file = bucket().file(storagePath);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [[data], [metadata]] = await Promise.all([
        file.download(),
        file.getMetadata(),
      ]);
      return { data, contentType: metadata.contentType };
    },
    statObject: async (storagePath) => {
      const file = bucket().file(storagePath);
      const [exists] = await file.exists();
      if (!exists) return null;
      const [metadata] = await file.getMetadata();
      return {
        contentType: metadata.contentType,
        size: Number(metadata.size ?? 0),
      };
    },
    getAccessToken: async (uid) =>
      (
        await refreshGoogleAccessTokenForUid(uid, {
          scope: DRIVE_FILE_SCOPE,
        })
      ).accessToken,
    downloadDriveFile: downloadDriveFileById,
    isKeptPagesGranted: (caller) =>
      isGlobalFeatureGranted(
        admin.firestore(),
        PAPER_KEPT_PAGES_FEATURE,
        caller.email ?? null,
        caller.uid
      ),
    isStudentPagesGranted: async (teacherUid) => {
      const email = await admin
        .auth()
        .getUser(teacherUid)
        .then((u) => u.email ?? null)
        .catch(() => undefined);
      if (email === undefined) return false;
      const [kept, student] = await Promise.all([
        isGlobalFeatureGranted(
          admin.firestore(),
          PAPER_KEPT_PAGES_FEATURE,
          email,
          teacherUid
        ),
        isGlobalFeatureGranted(
          admin.firestore(),
          PAPER_PAGES_STUDENT_VIEW_FEATURE,
          email,
          teacherUid
        ),
      ]);
      return kept && student;
    },
  };
}

function callerOf(
  auth:
    | {
        uid: string;
        token: {
          studentRole?: unknown;
          firebase?: { sign_in_provider?: string };
          email?: unknown;
          email_verified?: unknown;
          [claim: string]: unknown;
        };
      }
    | undefined
): Caller | null {
  if (!auth) return null;
  return {
    uid: auth.uid,
    studentRole: auth.token.studentRole === true,
    anonymous: auth.token.firebase?.sign_in_provider === 'anonymous',
    email:
      auth.token.email_verified === true && typeof auth.token.email === 'string'
        ? auth.token.email.toLowerCase()
        : null,
    claims: auth.token,
  };
}

const CALLABLE_OPTS = {
  memory: '256MiB' as const,
  timeoutSeconds: 60,
  cors: ALLOWED_ORIGINS,
  invoker: 'public' as const,
};

export const getPaperWrittenCropV1 = onCall(
  { ...CALLABLE_OPTS, memory: '512MiB', secrets: QUIZ_MEDIA_GOOGLE_SECRETS },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { read: true });
    return handleGetPaperWrittenCrop(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);

export const getPaperPageV1 = onCall(
  { ...CALLABLE_OPTS, memory: '512MiB', secrets: QUIZ_MEDIA_GOOGLE_SECRETS },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { read: true });
    return handleGetPaperPage(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);

export const updatePaperTranscriptV1 = onCall(
  { ...CALLABLE_OPTS, secrets: QUIZ_MEDIA_GOOGLE_SECRETS },
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request);
    return handleUpdatePaperTranscript(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);

export const setPaperBubbleAnswerV1 = onCall(
  CALLABLE_OPTS,
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request);
    return handleSetPaperBubbleAnswer(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);

export const applyPaperNewerScanV1 = onCall(
  CALLABLE_OPTS,
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request);
    return handleApplyPaperNewerScan(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);

export const transcribePaperBlankV1 = onCall(
  CALLABLE_OPTS,
  withDistrictCaller(async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleTranscribePaperBlank(
      buildDefaultPaperWrittenDeps(),
      callerOf(request.auth),
      request.data
    );
  })
);
