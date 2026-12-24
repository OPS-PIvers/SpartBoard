import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import { isForeignPointer } from '@/utils/pointerOwnership';
import { studentAccess, type StudentAccessInput } from '@/utils/studentAccess';

export type OwnWindow = StudentAccessInput['own'];

export async function readOwnWindow(
  uid: string,
  sessionId: string,
  teacherUid: string | null | undefined
): Promise<OwnWindow> {
  const snap = await getDoc(
    doc(db, 'student_assignments', uid, 'items', sessionId)
  ).catch(() => null);
  const pointer = snap?.exists() ? snap.data() : null;
  if (!pointer) return null;
  return isForeignPointer(pointer, { sessionId, teacherUid, kind: 'quiz' })
    ? null
    : { openAt: pointer.openAt, closeAt: pointer.closeAt };
}

export function canRetakeNow(
  session: QuizSession,
  response: Pick<QuizResponse, 'classId' | 'supportRun'>,
  uid: string | null,
  own: OwnWindow,
  now: number
): boolean {
  return (
    studentAccess({
      session: { ...session, passwordAll: false, passwordStudents: {} },
      uid,
      classKeys: response.classId ? [response.classId] : [],
      own,
      attempt: { pausedAt: response.supportRun?.pausedAt },
      now,
    }).door === 'open'
  );
}
