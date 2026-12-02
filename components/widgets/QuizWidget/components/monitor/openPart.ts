import { FieldPath, deleteField, doc, updateDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import {
  isWaitingAtStop,
  openedPartFor,
  partGrantKey,
  partGrantKeys,
  periodOfResponse,
  totalParts,
} from '@/utils/quizParts';

/** Who a part opens for: the whole session, one class period, or one student. */
export type OpenPartScope =
  | { kind: 'all' }
  | { kind: 'period'; name: string }
  | { kind: 'student'; response: QuizResponse };

/** Opens `part` past a Stop; the student's Stop screen then offers to start it. */
export async function openQuizPart(
  sessionId: string,
  scope: OpenPartScope,
  part: number
): Promise<void> {
  const ref = doc(db, 'quiz_sessions', sessionId);
  if (scope.kind === 'student') {
    const grantKey = partGrantKey(scope.response);
    if (!grantKey) throw new Error('Response has no student uid');
    const legacyKey = scope.response._responseKey;
    // The session doc is readable by every joiner, so a PIN-bearing response key never goes in it; an old one is cleared.
    if (legacyKey && legacyKey !== grantKey) {
      await updateDoc(
        ref,
        new FieldPath('partsOpen', 'students', grantKey),
        part,
        new FieldPath('partsOpen', 'students', legacyKey),
        deleteField()
      );
      return;
    }
    await updateDoc(
      ref,
      new FieldPath('partsOpen', 'students', grantKey),
      part
    );
    return;
  }
  const path =
    scope.kind === 'all'
      ? new FieldPath('partsOpen', 'all')
      : new FieldPath('partsOpen', 'periods', scope.name);
  await updateDoc(ref, path, part);
}

/** True while this response waits at a Stop the teacher hasn't opened past. */
export function isResponseWaiting(
  session: QuizSession,
  r: QuizResponse
): boolean {
  return isWaitingAtStop(
    r,
    openedPartFor(
      session.partsOpen,
      periodOfResponse(session, r),
      partGrantKeys(r)
    ),
    totalParts(session.sections)
  );
}
