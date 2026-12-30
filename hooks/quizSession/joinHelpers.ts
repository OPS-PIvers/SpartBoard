import { doc, getDoc, type DocumentSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import {
  QUIZ_SESSIONS_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
import { encodeResponseKeySegment } from '@/utils/quizResponseKey';

export function getErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

export const NOT_IN_CLASS_MESSAGE =
  'This quiz is for a different class. Ask your teacher to add you.';

export function sharesClass(
  sessionClassIds: unknown,
  claimClassIds: unknown
): boolean {
  if (!Array.isArray(sessionClassIds) || sessionClassIds.length === 0)
    return true;
  if (!Array.isArray(claimClassIds)) return false;
  return sessionClassIds.some((id) => claimClassIds.includes(id));
}

export const PIN_CANNOT_JOIN_MESSAGE =
  "This PIN can't join this quiz. Sign in with your school account.";

export function isPinRefusedByClassQuiz(
  sessionClassIds: unknown,
  pin: string
): boolean {
  return (
    Array.isArray(sessionClassIds) &&
    sessionClassIds.length > 0 &&
    encodeResponseKeySegment(pin).replace(/_/g, '').length >= 6
  );
}

export function seatRef(sessionId: string, uid: string) {
  return doc(db, QUIZ_SESSIONS_COLLECTION, sessionId, 'seats', uid);
}

export function logQuizJoinFirestoreError(
  op: string,
  err: unknown,
  ctx: Record<string, unknown>
): never {
  const code = getErrorCode(err);
  if (code === 'permission-denied') {
    console.warn(
      `[useQuizSession] permission-denied during joinQuizSession op=${op}:`,
      { op, code, ...ctx, err }
    );
  }
  throw err;
}

export async function findExistingResponseDoc(
  sessionId: string,
  authUid: string,
  isAnonymous: boolean,
  deterministicKey: string,
  paddedKey: string = deterministicKey
): Promise<{ key: string; snap: DocumentSnapshot | null }> {
  let deterministicSnap: DocumentSnapshot | null = null;
  try {
    deterministicSnap = await getDoc(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        deterministicKey
      )
    );
  } catch (err) {
    if (!isAnonymous || getErrorCode(err) !== 'permission-denied') throw err;
  }
  if (deterministicSnap?.exists()) {
    return { key: deterministicKey, snap: deterministicSnap };
  }
  if (isAnonymous && paddedKey !== deterministicKey) {
    try {
      const paddedSnap = await getDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          paddedKey
        )
      );
      if (paddedSnap.exists()) return { key: paddedKey, snap: paddedSnap };
    } catch (err) {
      if (getErrorCode(err) !== 'permission-denied') throw err;
    }
  }
  if (isAnonymous && deterministicKey !== authUid) {
    try {
      const legacySnap = await getDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          authUid
        )
      );
      if (legacySnap.exists()) {
        return { key: authUid, snap: legacySnap };
      }
    } catch (err) {
      if (getErrorCode(err) !== 'permission-denied') throw err;
      console.warn(
        '[useQuizSession] permission-denied on legacy response probe; treating as no doc.',
        { sessionId, authUid, err }
      );
    }
  }
  return { key: deterministicKey, snap: deterministicSnap };
}

export async function releasePaperRow(
  sessionId: string,
  responseKey: string
): Promise<void> {
  const res = await httpsCallable<
    { sessionId: string; responseKey: string },
    { released: boolean; reason?: string }
  >(
    functions,
    'releasePaperResponseV1'
  )({ sessionId, responseKey });
  if (!res.data.released) {
    throw new Error(
      `Could not release the row: ${res.data.reason ?? 'unknown'}`
    );
  }
}

export async function claimScannedResponse(
  sessionId: string,
  pin: string,
  period: string | undefined,
  classId: string | null
): Promise<boolean> {
  try {
    const res = await httpsCallable<
      { sessionId: string; pin: string; period: string; classId?: string },
      { claimed: boolean; reason?: string }
    >(
      functions,
      'claimPaperResponseV1'
    )({
      sessionId,
      pin,
      period: period ?? '',
      ...(classId ? { classId } : {}),
    });
    return res.data.claimed === true;
  } catch (err) {
    console.warn('[useQuizSession] paper row claim failed:', {
      code: getErrorCode(err),
    });
    return false;
  }
}
