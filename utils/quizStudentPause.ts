import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse } from '@/types';
import type { SupportRunState } from '@/functions/src/shared/supportStaff';
import { getServerNow } from '@/utils/serverTime';
import { teacherActionMark } from '@/utils/teacherActionMark';

export function nextStudentPause(
  run: SupportRunState | null | undefined,
  paused: boolean,
  now: number
): SupportRunState | null {
  const heldAt = typeof run?.pausedAt === 'number' ? run.pausedAt : null;
  const extraMs = typeof run?.extraMs === 'number' ? run.extraMs : 0;
  if (paused) return heldAt === null ? { extraMs, pausedAt: now } : null;
  return heldAt === null
    ? null
    : { extraMs: extraMs + Math.max(0, now - heldAt) };
}

export async function setQuizStudentPaused(
  sessionId: string,
  responseKey: string,
  paused: boolean
): Promise<void> {
  const ref = doc(db, 'quiz_sessions', sessionId, 'responses', responseKey);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const r = snap.data() as QuizResponse | undefined;
    if (!r || r.status === 'completed') return;
    const next = nextStudentPause(r.supportRun, paused, getServerNow());
    if (!next) return;
    tx.update(ref, {
      supportRun: next,
      supportAction: teacherActionMark(paused ? 'pause' : 'resume'),
      ...(paused ? {} : { lastWriteAt: serverTimestamp() }),
    });
  });
}
