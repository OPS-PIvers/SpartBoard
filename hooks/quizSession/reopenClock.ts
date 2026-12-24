import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { QUIZ_ASSIGNMENTS_COLLECTION } from '@/hooks/quizAssignments/writers';
import type { QuizAssignment, QuizResponse, StudentOverride } from '@/types';
import {
  attemptClockRanOut,
  classPauses,
  timestampMillis,
} from '@/utils/quizTimeLimit';

type ReopenSession = Parameters<typeof classPauses>[0] & {
  timeLimitMinutes?: number | null;
};

export function supportRunHeldTime(run: QuizResponse['supportRun']): boolean {
  return (
    (typeof run?.extraMs === 'number' && run.extraMs > 0) ||
    typeof run?.pausedAt === 'number'
  );
}

export async function readReopenTimeMultiplier(
  session:
    | {
        teacherUid?: string;
        assignmentId?: string;
        timeLimitMinutes?: number | null;
      }
    | null
    | undefined,
  writerUid: string | undefined,
  studentUid: string
): Promise<StudentOverride['timeMultiplier']> {
  const { teacherUid, assignmentId, timeLimitMinutes } = session ?? {};
  if (!timeLimitMinutes || !assignmentId || !teacherUid) return undefined;
  if (teacherUid !== writerUid) return undefined;
  const snap = await getDoc(
    doc(db, 'users', teacherUid, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
  );
  if (!snap.exists()) return undefined;
  const assignment = snap.data() as Partial<QuizAssignment>;
  return assignment.overridesByStudentUid?.[studentUid]?.timeMultiplier;
}

export function reopenRestartsClock(
  target: QuizResponse,
  session: ReopenSession,
  serverNow: number,
  multiplier: StudentOverride['timeMultiplier']
): boolean {
  if (supportRunHeldTime(target.supportRun)) return true;
  const { pauseSpans, pausedAt } = classPauses(session, target.classId, {
    uid: target.studentUid,
    now: serverNow,
  });
  return attemptClockRanOut(
    target.timeUp,
    timestampMillis(target.attemptStartedAt),
    session.timeLimitMinutes,
    serverNow,
    pausedAt === undefined
      ? pauseSpans
      : [...pauseSpans, { from: pausedAt, to: serverNow }],
    multiplier
  );
}
