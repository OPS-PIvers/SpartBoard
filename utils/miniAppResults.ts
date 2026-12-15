// Client side of Mini App results v2 (docs/plans/shipped/MINI_APP_RESULTS.md).
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  AssignmentMode,
  GlobalFeature,
  MiniAppAnswerKey,
  PublishedMiniAppResult,
  QuizScoreVisibility,
} from '@/types';
import { logError } from '@/utils/logError';

/** Results v2 needs the preview flag AND Mini App submissions on in Organization settings. */
export const miniAppResultsOn = (
  canAccessFeature: (id: GlobalFeature) => boolean,
  assignmentMode: AssignmentMode
): boolean =>
  assignmentMode === 'submissions' && canAccessFeature('mini-app-results');

export interface MiniAppResultsChoice {
  attemptLimit: number | null;
  showCorrectAnswers: boolean;
}

/** D8/D9 defaults: one attempt, score and right or wrong shown. */
export const DEFAULT_MINI_APP_RESULTS: MiniAppResultsChoice = {
  attemptLimit: 1,
  showCorrectAnswers: true,
};

export const formatMiniAppResultsChoice = (v: MiniAppResultsChoice): string =>
  `${v.attemptLimit === null ? 'Unlimited attempts' : v.attemptLimit === 1 ? '1 attempt' : `${v.attemptLimit} attempts`}${v.showCorrectAnswers ? ', score shown' : ''}`;

/** The teacher's answer key for an app, or null when it has none. */
export async function loadMiniAppKey(
  uid: string,
  appId: string
): Promise<MiniAppAnswerKey | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'mini_app_keys', appId));
    return snap.exists() ? (snap.data() as MiniAppAnswerKey) : null;
  } catch (err) {
    logError('miniAppResults.loadKey', err, { appId });
    return null;
  }
}

export type MiniAppSubmitKind = 'result' | 'legacy' | 'done';

export interface MiniAppSubmitResponse {
  attempt: number;
  attemptsLeft: number | null;
  score?: number;
  maxScore?: number;
  items?: { id: string; correct: boolean }[];
}

export async function submitMiniAppResult(
  sessionId: string,
  kind: MiniAppSubmitKind,
  payload: unknown
): Promise<MiniAppSubmitResponse> {
  const callable = httpsCallable<
    { sessionId: string; kind: MiniAppSubmitKind; payload: unknown },
    MiniAppSubmitResponse
  >(functions, 'submitMiniAppResultV1');
  const res = await callable({ sessionId, kind, payload: payload ?? null });
  return res.data;
}

/** Maps a callable failure to the code the frame helper rejects with. */
export function submitErrorCode(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String(err.code)
      : '';
  if (code.endsWith('resource-exhausted')) return 'attempts-exhausted';
  if (code.endsWith('invalid-argument')) return 'invalid-result';
  if (code.endsWith('failed-precondition')) return 'closed';
  if (code.endsWith('permission-denied')) return 'not-allowed';
  return 'failed';
}

const isPermissionDenied = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  String(err.code).endsWith('permission-denied');

/** A student's own submission summary, or their receipt when the summary is teacher-only; null when neither exists. */
export async function readOwnMiniAppSubmission(
  sessionId: string,
  docId: string,
  /** The session, when the caller already has it; saves a read. */
  knownSession?: { summaryHidden?: unknown }
): Promise<Record<string, unknown> | null> {
  try {
    const snap = await getDoc(
      doc(db, 'mini_app_sessions', sessionId, 'submissions', docId)
    );
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    if (!isPermissionDenied(err)) throw err;
    const session =
      knownSession ??
      (await getDoc(doc(db, 'mini_app_sessions', sessionId))
        .then((s) => s.data())
        .catch(() => undefined));
    // Only a summaryHidden session refuses the summary on purpose; anything else keeps today's error.
    if (session?.summaryHidden !== true) throw err;
    try {
      const receipt = await getDoc(
        doc(db, 'mini_app_sessions', sessionId, 'receipts', docId)
      );
      return receipt.exists() ? receipt.data() : null;
    } catch (receiptErr) {
      // Every submit writes a receipt, so a refused (missing) one means nothing submitted.
      if (isPermissionDenied(receiptErr)) return null;
      throw receiptErr;
    }
  }
}

/** Publishes (or with 'none', unpublishes) an ended assignment's results to its students. */
export async function publishMiniAppScores(
  sessionId: string,
  visibility: QuizScoreVisibility
): Promise<{ published: number }> {
  const callable = httpsCallable<
    { sessionId: string; visibility: QuizScoreVisibility },
    { published: number }
  >(functions, 'publishMiniAppScoresV1');
  const res = await callable({ sessionId, visibility });
  return res.data;
}

/** Shows, hides or returns some students to the class level on an ended assignment. */
export async function setMiniAppStudentResults(
  input: { sessionId: string; keys: string[] } & (
    | {
        action: 'show';
        visibility: Exclude<QuizScoreVisibility, 'none'>;
        expiresAt: number | null;
      }
    | { action: 'hide' | 'clear' }
  )
): Promise<{ responsesUpdated: number; skipped: number }> {
  const callable = httpsCallable<
    typeof input,
    { responsesUpdated: number; skipped: number }
  >(functions, 'setMiniAppStudentResultsV1');
  const res = await callable(input);
  return res.data;
}

/** Results a teacher showed this student alone, or null when there are none or their end date passed. */
export async function readPublishedMiniAppOverride(
  sessionId: string,
  docId: string
): Promise<PublishedMiniAppResult | null> {
  try {
    const snap = await getDoc(
      doc(db, 'mini_app_sessions', sessionId, 'publishedOverride', docId)
    );
    return snap.exists() ? (snap.data() as PublishedMiniAppResult) : null;
  } catch (err) {
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}

/** The student's own published results, or null when none were published for them. */
export async function readPublishedMiniAppResult(
  sessionId: string,
  docId: string
): Promise<PublishedMiniAppResult | null> {
  try {
    const snap = await getDoc(
      doc(db, 'mini_app_sessions', sessionId, 'published', docId)
    );
    return snap.exists() ? (snap.data() as PublishedMiniAppResult) : null;
  } catch (err) {
    // A missing doc reads as refused, since the rule checks its studentUid.
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}
