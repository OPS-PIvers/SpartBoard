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

type TimeMultiplier = StudentOverride['timeMultiplier'];

function asTimeMultiplier(value: unknown): TimeMultiplier {
  return value === 1.5 || value === 2 || value === 'unlimited'
    ? value
    : undefined;
}

function clockAlreadyForfeit(target: QuizResponse): boolean {
  return target.timeUp === true || supportRunHeldTime(target.supportRun);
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
  target: QuizResponse,
  loadedOverrides: QuizAssignment['overridesByStudentUid'] | null | undefined
): Promise<TimeMultiplier> {
  const { teacherUid, assignmentId, timeLimitMinutes } = session ?? {};
  if (!timeLimitMinutes || clockAlreadyForfeit(target)) return undefined;
  if (loadedOverrides)
    return asTimeMultiplier(loadedOverrides[target.studentUid]?.timeMultiplier);
  if (!assignmentId || !teacherUid || teacherUid !== writerUid)
    return undefined;
  const snap = await getDoc(
    doc(db, 'users', teacherUid, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)
  );
  if (!snap.exists()) return undefined;
  const assignment: Partial<QuizAssignment> = snap.data();
  return asTimeMultiplier(
    assignment.overridesByStudentUid?.[target.studentUid]?.timeMultiplier
  );
}

export function reopenRestartsClock(
  target: QuizResponse,
  session: ReopenSession,
  serverNow: number,
  multiplier: TimeMultiplier
): boolean {
  if (clockAlreadyForfeit(target)) return true;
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
