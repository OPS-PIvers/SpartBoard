import { doc, getDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '@/config/firebase';
import type { QuizAttemptLedger } from '@/types';
import type { QuizSessionMatch } from '@/utils/quizJoinCodes';
import { QUIZ_ATTEMPT_LEDGER_COLLECTION } from '@/hooks/quizSession/collections';
import { quizLedgerKey } from '@/hooks/quizSession/draftHelpers';
import { getErrorCode } from '@/hooks/quizSession/joinHelpers';

const LOOKUP_REUSE_MS = 5000;

export interface LookedUpSession {
  code: string;
  teacherUid: string | undefined;
  uid: string | undefined;
  at: number;
  match: QuizSessionMatch;
}

export function keepLookup(
  code: string,
  teacherUid: string | undefined,
  uid: string | undefined,
  match: QuizSessionMatch
): LookedUpSession {
  return { code, teacherUid, uid, at: Date.now(), match };
}

export function reusableLookup(
  lookedUp: LookedUpSession | null,
  code: string,
  teacherUid: string | undefined,
  user: Pick<User, 'uid' | 'isAnonymous'>
): QuizSessionMatch[] | null {
  if (!lookedUp || user.isAnonymous) return null;
  const age = Date.now() - lookedUp.at;
  return lookedUp.code === code &&
    lookedUp.teacherUid === teacherUid &&
    lookedUp.uid === user.uid &&
    age >= 0 &&
    age < LOOKUP_REUSE_MS
    ? [lookedUp.match]
    : null;
}

export async function readLedgerCompleted(
  sessionId: string,
  studentUid: string
): Promise<number> {
  const snap = await getDoc(
    doc(
      db,
      QUIZ_ATTEMPT_LEDGER_COLLECTION,
      quizLedgerKey(sessionId, studentUid)
    )
  ).catch((err: unknown) => {
    if (getErrorCode(err) !== 'permission-denied') throw err;
    console.warn(
      '[useQuizSession] permission-denied reading ledger; treating as 0',
      { sessionId, studentUid, err }
    );
    return null;
  });
  return snap?.exists()
    ? ((snap.data() as QuizAttemptLedger).completedAttempts ?? 0)
    : 0;
}

export function startLedgerRead(
  sessionId: string,
  studentUid: string
): Promise<number> {
  const read = readLedgerCompleted(sessionId, studentUid);
  read.catch(() => undefined);
  return read;
}
