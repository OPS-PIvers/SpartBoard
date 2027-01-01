import { appendPauseSpan, hasOpenPause } from '@/utils/quizTimeLimit';
import {
  deleteField,
  doc,
  getDoc,
  runTransaction,
  writeBatch,
  type SetOptions,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  findQuizSessionsByCode,
  readJoinCodeOwner,
} from '@/utils/quizJoinCodes';
import { workedAfterPass } from '@/functions/src/shared/passWindows';
import {
  readsStudentTimeDocs,
  type StudentTimePatch,
} from '@/functions/src/shared/studentTimeDocs';
import {
  setStudentTimeDocs,
  withAllStudentTimes,
} from '@/utils/studentTimeDocs';
import type { QuizResponse, QuizSession, QuizSessionSection } from '@/types';
import {
  acceptsStudents,
  assignmentLifecyclePatches,
  deriveRunState,
  type AssignmentLifecycleEvent,
  type AssignmentLifecyclePatches,
} from '@/utils/sessionLifecycle';
import { QUIZ_SESSIONS_COLLECTION } from '../useQuizSession';
import { clearPublishedGrade, type GradeWrite } from './gradeDocs';

export const QUIZ_ASSIGNMENTS_COLLECTION = 'quiz_assignments';

export async function commitQuizLifecycle(
  userId: string,
  assignmentId: string,
  event: AssignmentLifecycleEvent,
  extraSessionPatch?: (session: QuizSession) => Record<string, unknown>
): Promise<AssignmentLifecyclePatches | null> {
  const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId);
  const assignmentRef = doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId
  );
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    const session = await withAllStudentTimes(
      sessionRef,
      snap.data() as QuizSession | undefined
    );
    const ended = session
      ? deriveRunState('quiz', session)?.phase === 'ended'
      : false;
    if (ended && (event.type === 'pause' || event.type === 'resume')) {
      return null;
    }
    const now = Date.now();
    const patches = assignmentLifecyclePatches('quiz', event, now);
    const pauseSpans =
      session?.status === 'paused' && event.type === 'resume'
        ? appendPauseSpan(session.pauseSpans, session.pausedAt, now)
        : null;
    const clearPicks =
      event.type === 'end' || event.type === 'reopen'
        ? { reopenedFor: deleteField() }
        : {};
    const clearHold =
      event.type === 'end' &&
      session?.passHold &&
      (session.reopenedFor?.length ?? 0) > 0
        ? { passHold: deleteField() }
        : {};
    const clearPasses: Record<string, unknown> = {};
    const times: Record<string, StudentTimePatch> = {};
    for (const uid of (session && Object.keys(clearPicks).length > 0
      ? session.reopenedFor
      : null) ?? []) {
      times[uid] = { reopenedFor: deleteField() };
      if (event.type !== 'end' || !session) continue;
      const worked = workedAfterPass(session, uid, now);
      times[uid].studentAccess = deleteField();
      times[uid].studentAccessFrom = deleteField();
      if (worked) times[uid].studentWorked = worked;
      clearPasses[`studentAccess.${uid}`] = deleteField();
      clearPasses[`studentAccessFrom.${uid}`] = deleteField();
      if (worked) clearPasses[`studentWorked.${uid}`] = worked;
    }
    const clearMarks =
      event.type === 'reopen' || event.type === 'resume'
        ? { closedAt: deleteField(), doneAt: deleteField() }
        : {};
    const pausesRunning =
      event.type === 'pause' && !!session && session.status !== 'paused';
    const neverStamped =
      pausesRunning && (await tx.get(assignmentRef)).data()?.openedAt == null;
    const opened =
      event.type === 'resume' || neverStamped ? { openedAt: now } : {};
    tx.update(assignmentRef, {
      ...patches.assignment,
      ...clearPicks,
      ...clearHold,
      ...clearMarks,
      ...opened,
    });
    const sessionPatch = { ...patches.session };
    if (
      session &&
      hasOpenPause(session.pauseSpans, session.pausedAt) &&
      (event.type === 'reopen' ||
        (event.type === 'pause' && session.status === 'paused'))
    ) {
      delete sessionPatch.pausedAt;
    }
    tx.update(sessionRef, {
      ...sessionPatch,
      ...(event.type === 'end' ? { revealedAnswers: deleteField() } : {}),
      ...(readsStudentTimeDocs(session)
        ? {}
        : { ...clearPicks, ...clearPasses }),
      ...clearHold,
      ...(pauseSpans ? { pauseSpans } : {}),
      ...(session && extraSessionPatch ? extraSessionPatch(session) : {}),
    });
    setStudentTimeDocs(tx, sessionRef, times);
    return patches;
  });
}

export async function allocateJoinCode(): Promise<string> {
  const candidate = () =>
    Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, '0');
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = candidate();
    if ((await readJoinCodeOwner(code)) !== null) continue;
    const matches = await findQuizSessionsByCode(code);
    if (!matches.some((m) => acceptsStudents('quiz', m.data))) return code;
  }
  return candidate();
}

export async function readPublishSession(assignmentId: string): Promise<{
  session: QuizSession | undefined;
  sections: QuizSessionSection[] | undefined;
}> {
  const snap = await getDoc(doc(db, QUIZ_SESSIONS_COLLECTION, assignmentId));
  const session = snap.data() as QuizSession | undefined;
  return {
    session,
    sections: session?.sections?.length ? session.sections : undefined,
  };
}

const RESPONSE_BATCH_WRITES = 400;

export interface ResponsePatch {
  ref: ReturnType<typeof doc>;
  patch: Record<string, unknown> | null;
  grade?: GradeWrite;
}

export interface ResponseWrite {
  patch: Record<string, unknown>;
  grade?: GradeWrite;
}

interface WriteTarget {
  update(ref: ReturnType<typeof doc>, data: Record<string, unknown>): unknown;
  set(
    ref: ReturnType<typeof doc>,
    data: Record<string, unknown>,
    options?: SetOptions
  ): unknown;
  delete(ref: ReturnType<typeof doc>): unknown;
}

const opsOf = (p: ResponsePatch) => (p.patch ? 1 : 0) + (p.grade ? 1 : 0);

export function applyGradeWrite(target: WriteTarget, grade: GradeWrite): void {
  if ('clearPublished' in grade)
    target.set(grade.ref, clearPublishedGrade(), { merge: true });
  else if (grade.data) target.set(grade.ref, { ...grade.data });
  else target.delete(grade.ref);
}

function applyResponsePatch(target: WriteTarget, p: ResponsePatch): void {
  if (p.patch) target.update(p.ref, p.patch);
  if (p.grade) applyGradeWrite(target, p.grade);
}

export async function commitResponsePatches(
  firstBatch: ReturnType<typeof writeBatch>,
  reserved: number,
  patches: ResponsePatch[]
): Promise<void> {
  let batch = firstBatch;
  let used = reserved;
  for (const p of patches) {
    const ops = opsOf(p);
    if (ops === 0) continue;
    if (used + ops > RESPONSE_BATCH_WRITES) {
      await batch.commit();
      batch = writeBatch(db);
      used = 0;
    }
    applyResponsePatch(batch, p);
    used += ops;
  }
  await batch.commit();
}

const PAPER_TRANSACTION_CONCURRENCY = 10;

export async function commitPaperWrittenPatches(
  refs: ReturnType<typeof doc>[],
  buildPatch: (data: QuizResponse, responseKey: string) => ResponseWrite | null
): Promise<number> {
  let written = 0;
  for (let i = 0; i < refs.length; i += PAPER_TRANSACTION_CONCURRENCY) {
    const results = await Promise.all(
      refs.slice(i, i + PAPER_TRANSACTION_CONCURRENCY).map((ref) =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return false;
          const write = buildPatch(snap.data() as QuizResponse, snap.id);
          if (!write) return false;
          tx.update(ref, write.patch);
          if (write.grade) applyGradeWrite(tx, write.grade);
          return true;
        })
      )
    );
    written += results.filter(Boolean).length;
  }
  return written;
}
