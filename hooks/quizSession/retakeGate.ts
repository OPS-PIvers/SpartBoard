import {
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  type UpdateData,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse, QuizSession, VideoActivitySession } from '@/types';
import { retakeKeyStrip } from '@/hooks/quizSession/responseKeys';
import { isForeignPointer } from '@/functions/src/shared/pointerOwnership';
import {
  needsQuizPassword,
  QuizPasswordRequiredError,
} from '@/utils/quizPasswords';
import { getServerNow } from '@/utils/serverTime';
import {
  studentAccess,
  type StudentAccessInput,
} from '@/functions/src/shared/studentAccess';

const errorCode = (err: unknown): unknown =>
  err && typeof err === 'object' && 'code' in err ? err.code : null;

type OwnWindow = StudentAccessInput['own'];

async function readOwnWindow(
  uid: string,
  sessionId: string,
  teacherUid: string | null | undefined,
  kind: 'quiz' | 'video-activity'
): Promise<OwnWindow> {
  const snap = await getDoc(
    doc(db, 'student_assignments', uid, 'items', sessionId)
  ).catch((err: unknown) => {
    if (errorCode(err) === 'permission-denied') return null;
    throw err;
  });
  const pointer = snap?.exists() ? snap.data() : null;
  if (!pointer || isForeignPointer(pointer, { sessionId, teacherUid, kind }))
    return null;
  return { openAt: pointer.openAt, closeAt: pointer.closeAt };
}

function doorOpen(
  session: object,
  input: Omit<StudentAccessInput, 'session'>
): boolean {
  return (
    studentAccess({
      ...input,
      session: { ...session, passwordAll: false, passwordStudents: {} },
    }).door === 'open'
  );
}

export function canRetakeNow(
  session: QuizSession,
  response: Pick<QuizResponse, 'classId' | 'supportRun'>,
  uid: string | null,
  own: OwnWindow,
  now = getServerNow()
): boolean {
  return doorOpen(session, {
    uid,
    classKeys: response.classId ? [response.classId] : [],
    own,
    attempt: { pausedAt: response.supportRun?.pausedAt },
    now,
  });
}

export function canRetakeVideoNow(
  session: VideoActivitySession,
  classKeys: readonly string[],
  uid: string | null,
  own: OwnWindow,
  now = getServerNow()
): boolean {
  return doorOpen(session, { uid, classKeys, own, now });
}

export async function videoRetakeCheck(
  sessionId: string,
  teacherUid: string,
  classKeys: readonly string[],
  uid: string,
  isAnonymous: boolean
): Promise<(session: VideoActivitySession) => boolean> {
  try {
    const own = isAnonymous
      ? null
      : await readOwnWindow(uid, sessionId, teacherUid, 'video-activity');
    return (session) => canRetakeVideoNow(session, classKeys, uid, own);
  } catch {
    return () => false;
  }
}

export async function retakeGate(
  sessionId: string,
  session: QuizSession,
  response: Pick<QuizResponse, 'classId' | 'supportRun'>,
  uid: string,
  isAnonymous: boolean
): Promise<{ open: boolean; periodKeys: string[] }> {
  const open = await (
    isAnonymous
      ? Promise.resolve(null)
      : readOwnWindow(uid, sessionId, session.teacherUid, 'quiz')
  ).then(
    (own) => canRetakeNow(session, response, uid, own),
    () => false
  );
  if (open && needsQuizPassword(session, uid))
    throw new QuizPasswordRequiredError(sessionId);
  const { classId } = response;
  return {
    open,
    periodKeys: classId && session.periodAccess?.[classId] ? [classId] : [],
  };
}

export function retakePatch(
  session: Pick<QuizSession, 'bankSlots'>,
  existing: QuizResponse,
  hasTimeLimit: boolean,
  classPeriod: string | undefined
): UpdateData<QuizResponse> {
  return {
    status: 'joined',
    answers: [],
    score: null,
    submittedAt: null,
    preSyncVersion: 0,
    ...(hasTimeLimit ? { attemptStartedAt: serverTimestamp() } : {}),
    ...(existing.timeUp ? { timeUp: deleteField() } : {}),
    ...(existing.partsDone != null ? { partsDone: deleteField() } : {}),
    ...(existing.partHeld != null ? { partHeld: deleteField() } : {}),
    ...retakeKeyStrip(existing),
    ...(Array.isArray(session.bankSlots) && session.bankSlots.length > 0
      ? { servedQuestionIds: deleteField() }
      : {}),
    lastWriteAt: serverTimestamp(),
    ...(classPeriod && existing.classPeriod !== classPeriod
      ? { classPeriod }
      : {}),
  };
}
