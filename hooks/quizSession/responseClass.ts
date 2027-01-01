import { doc, getDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from '@/config/firebase';
import { isForeignPointer } from '@/functions/src/shared/pointerOwnership';
import {
  classesInPeriod,
  ownSessionClasses,
  pickResponseClass,
  type ResponseClassSession,
} from '@/utils/responseClass';

export async function readClaimClassIds(
  user: Pick<User, 'getIdTokenResult'>
): Promise<unknown> {
  try {
    return (await user.getIdTokenResult()).claims?.classIds;
  } catch (err) {
    console.warn('[responseClass] Failed to read SSO classIds claim:', err);
    return undefined;
  }
}

async function readPointerClass(
  uid: string,
  sessionId: string,
  teacherUid: string | null | undefined,
  kind: 'quiz' | 'video-activity'
): Promise<string | null> {
  try {
    const snap = await getDoc(
      doc(db, 'student_assignments', uid, 'items', sessionId)
    );
    const pointer = snap.exists() ? snap.data() : null;
    if (!pointer || isForeignPointer(pointer, { sessionId, teacherUid, kind }))
      return null;
    return typeof pointer.classId === 'string' ? pointer.classId : null;
  } catch (err) {
    console.warn('[responseClass] Failed to read the pointer class:', err);
    return null;
  }
}

export async function responseClassForJoin(input: {
  session: ResponseClassSession & { teacherUid?: string | null };
  sessionId: string;
  uid: string;
  kind: 'quiz' | 'video-activity';
  claimClassIds: unknown;
  classPeriod?: string | null;
}): Promise<string | undefined> {
  const { session, claimClassIds, classPeriod } = input;
  const open = classesInPeriod(
    session,
    ownSessionClasses(session, claimClassIds),
    classPeriod
  );
  const pointerClass =
    open.length > 1
      ? await readPointerClass(
          input.uid,
          input.sessionId,
          session.teacherUid,
          input.kind
        )
      : null;
  return pickResponseClass(session, claimClassIds, {
    classPeriod,
    preferred: [pointerClass],
  });
}
