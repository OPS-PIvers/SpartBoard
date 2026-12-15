// Shows or hides one ended v2 Mini App assignment's results to some students, apart from the class.
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import * as admin from './firebaseAdmin';
import './functionsInit';
import { ALLOWED_ORIGINS } from './classlinkShared';
import { isRecord } from './miniAppGrading';
import {
  isHiddenOverride,
  resultForSubmission,
  type MiniAppScoreVisibility,
} from './miniAppPublish';
import { assertViewAsAllowed } from './viewAsGuard';

const SESSIONS = 'mini_app_sessions';
const MAX_ID_LENGTH = 128;
const MAX_KEYS = 200;
const SHOWN_LEVELS: readonly Exclude<MiniAppScoreVisibility, 'none'>[] = [
  'score-only',
  'score-and-responses',
  'score-responses-and-answers',
];

export type StudentResultsAction =
  | {
      action: 'show';
      visibility: Exclude<MiniAppScoreVisibility, 'none'>;
      expiresAt: number | null;
    }
  | { action: 'hide' }
  | { action: 'clear' };

const validId = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= MAX_ID_LENGTH &&
  !v.includes('/');

export function parseStudentResultsInput(raw: unknown): {
  sessionId: string;
  keys: string[];
} & StudentResultsAction {
  const data = isRecord(raw) ? raw : {};
  if (!validId(data.sessionId))
    throw new HttpsError('invalid-argument', 'sessionId is required.');
  const keys = data.keys;
  if (
    !Array.isArray(keys) ||
    keys.length === 0 ||
    keys.length > MAX_KEYS ||
    !keys.every(validId)
  )
    throw new HttpsError('invalid-argument', 'keys are not valid.');
  const base = { sessionId: data.sessionId, keys: [...new Set(keys)] };
  if (data.action === 'hide' || data.action === 'clear')
    return { ...base, action: data.action };
  if (data.action !== 'show')
    throw new HttpsError('invalid-argument', 'action is not valid.');
  if (
    !SHOWN_LEVELS.includes(
      data.visibility as Exclude<MiniAppScoreVisibility, 'none'>
    )
  )
    throw new HttpsError('invalid-argument', 'visibility is not valid.');
  const expiresAt = data.expiresAt ?? null;
  if (
    expiresAt !== null &&
    (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt))
  )
    throw new HttpsError('invalid-argument', 'expiresAt is not valid.');
  return {
    ...base,
    action: 'show',
    visibility: data.visibility as Exclude<MiniAppScoreVisibility, 'none'>,
    expiresAt,
  };
}

export async function handleSetMiniAppStudentResults(
  db: admin.firestore.Firestore,
  caller: { uid: string; studentRole: boolean } | null,
  rawInput: unknown,
  nowMs: number
): Promise<{ responsesUpdated: number; skipped: number }> {
  if (!caller || caller.studentRole)
    throw new HttpsError('unauthenticated', 'Sign in required.');
  const input = parseStudentResultsInput(rawInput);
  const sessionRef = db.collection(SESSIONS).doc(input.sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists)
    throw new HttpsError('not-found', 'Assignment not found.');
  const session: Record<string, unknown> = sessionSnap.data() ?? {};
  if (session.teacherUid !== caller.uid)
    throw new HttpsError('permission-denied', 'Not your assignment.');
  if (session.resultsVersion !== 2 || session.mode === 'view-only')
    throw new HttpsError(
      'failed-precondition',
      'This assignment has no scores to show.'
    );
  if (session.status !== 'ended')
    throw new HttpsError(
      'failed-precondition',
      'End the assignment before showing results.'
    );
  const classLevel = SHOWN_LEVELS.find((l) => l === session.scoreVisibility);
  const keyRaw =
    input.action === 'hide' && !classLevel
      ? null
      : ((await sessionRef.collection('private').doc('key').get()).data() ??
        null);

  let responsesUpdated = 0;
  let skipped = 0;
  for (const key of input.keys) {
    const subRef = sessionRef.collection('submissions').doc(key);
    const sub = await subRef.get();
    if (!sub.exists) {
      skipped += 1;
      continue;
    }
    const overrideRef = sessionRef.collection('publishedOverride').doc(key);
    const classRef = sessionRef.collection('published').doc(key);
    if (input.action === 'show') {
      const result = await resultForSubmission(
        sub,
        session,
        keyRaw,
        input.visibility,
        nowMs
      );
      if (!result) {
        skipped += 1;
        continue;
      }
      // Students look for their own copy only once the session says one exists.
      if (session.studentResultsShown !== true) {
        await sessionRef.update({ studentResultsShown: true });
        session.studentResultsShown = true;
      }
      await overrideRef.set({ ...result, expiresAt: input.expiresAt });
      // A student shown after being hidden gets the class copy back for when this ends.
      if (classLevel && isHiddenOverride(sub.data()?.resultsOverride)) {
        const classCopy = await resultForSubmission(
          sub,
          session,
          keyRaw,
          classLevel,
          nowMs
        );
        if (classCopy) await classRef.set(classCopy);
      }
      await subRef.update({
        resultsOverride: {
          mode: 'shown',
          visibility: input.visibility,
          publishedAt: nowMs,
          expiresAt: input.expiresAt,
        },
      });
    } else if (input.action === 'hide') {
      // Hide first, so a failure never leaves a copy readable.
      await subRef.update({
        resultsOverride: { mode: 'hidden', publishedAt: nowMs },
      });
      await overrideRef.delete();
      await classRef.delete();
    } else {
      await overrideRef.delete();
      if (classLevel) {
        const classCopy = await resultForSubmission(
          sub,
          session,
          keyRaw,
          classLevel,
          nowMs
        );
        if (classCopy) await classRef.set(classCopy);
      }
      await subRef.update({
        resultsOverride: admin.firestore.FieldValue.delete(),
      });
    }
    responsesUpdated += 1;
  }
  return { responsesUpdated, skipped };
}

export const setMiniAppStudentResultsV1 = onCall(
  {
    memory: '256MiB',
    timeoutSeconds: 120,
    cors: ALLOWED_ORIGINS,
    invoker: 'public',
  },
  async (request) => {
    await assertViewAsAllowed(request, { outward: true });
    return handleSetMiniAppStudentResults(
      admin.firestore(),
      request.auth
        ? {
            uid: request.auth.uid,
            studentRole: request.auth.token.studentRole === true,
          }
        : null,
      request.data,
      Date.now()
    );
  }
);
