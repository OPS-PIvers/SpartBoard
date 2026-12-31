import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import type {
  AssignmentMode,
  MiniAppAnswerKey,
  PublishedMiniAppResult,
  QuizScoreVisibility,
} from '@/types';
import { logError } from '@/utils/logError';

export const miniAppResultsOn = (assignmentMode: AssignmentMode): boolean =>
  assignmentMode === 'submissions';

export interface MiniAppResultsChoice {
  attemptLimit: number | null;
  showCorrectAnswers: boolean;
}

export const DEFAULT_MINI_APP_RESULTS: MiniAppResultsChoice = {
  attemptLimit: 1,
  showCorrectAnswers: true,
};

export const formatMiniAppResultsChoice = (v: MiniAppResultsChoice): string =>
  `${v.attemptLimit === null ? 'Unlimited attempts' : v.attemptLimit === 1 ? '1 attempt' : `${v.attemptLimit} attempts`}${v.showCorrectAnswers ? ', score shown' : ''}`;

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

export async function readOwnMiniAppSubmission(
  sessionId: string,
  docId: string,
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
    if (session?.summaryHidden !== true) throw err;
    try {
      const receipt = await getDoc(
        doc(db, 'mini_app_sessions', sessionId, 'receipts', docId)
      );
      return receipt.exists() ? receipt.data() : null;
    } catch (receiptErr) {
      if (isPermissionDenied(receiptErr)) return null;
      throw receiptErr;
    }
  }
}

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

export async function deleteMiniAppAttempt(
  sessionId: string,
  responseKey: string,
  attempt: number
): Promise<void> {
  await httpsCallable<
    { sessionId: string; responseKey: string; attempt: number },
    { current: number }
  >(
    functions,
    'deleteMiniAppAttemptV1'
  )({ sessionId, responseKey, attempt });
}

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
    if (isPermissionDenied(err)) return null;
    throw err;
  }
}
