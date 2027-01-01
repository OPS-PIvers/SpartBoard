import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  where,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizResponse, QuizSession } from '@/types';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
  type QuizSessionContent,
} from '@/utils/quizSessionContent';
import {
  buildTeacherSubmitUpdate,
  isUnopenedScanRow,
} from '@/utils/quizTeacherSubmit';
import { responseInClass } from '@/utils/assignedStatus';
import {
  passesAtClose,
  type OwnTimesByStudentUid,
} from '@/utils/passesAtClose';
import {
  withAllStudentTimes,
  withStudentTimesIn,
} from '@/utils/studentTimeDocs';
import { logError } from '@/utils/logError';
import { opensWithClass } from '@/utils/periodAccess';
import { staysOpenAtClose } from '@/utils/staysOpenAtClose';

export const END_TURN_IN_DELAY_MS = 125_000;

const SESSIONS = 'quiz_sessions';
const RESPONSES = 'responses';
const QUIZ_ASSIGNMENTS = 'quiz_assignments';

export async function finalizeOpenQuizResponses(
  sessionId: string,
  now: number = Date.now()
): Promise<void> {
  await finalizeOpen(sessionId, now, isEnded);
}

export async function finalizeClassQuizResponses(
  sessionId: string,
  classKey: string,
  closedAt: number,
  now: number = Date.now()
): Promise<void> {
  const gate: SessionGate = (s) => {
    const row = s?.periodAccess?.[classKey];
    return row?.state === 'closed' && row.closedAt === closedAt;
  };
  await finalizeOpen(sessionId, now, gate, (r, s, ownTimes) => {
    const label = s.periodAccess?.[classKey]?.label ?? '';
    return (
      responseInClass(r, classKey, label) &&
      !waitsForOwnTimes(s, r.studentUid, ownTimes, now) &&
      !staysOpenAtClose(s, r, now, { blank: false, closeAt: closedAt })
    );
  });
}

function waitsForOwnTimes(
  s: QuizSession,
  uid: string,
  ownTimes: OwnTimesByStudentUid | undefined,
  now: number
): boolean {
  if (opensWithClass(s, uid))
    return (
      !ownTimes?.[uid] ||
      passesAtClose(s, ownTimes, now)?.students[uid] !== undefined
    );
  return (
    s.studentOwnTimes?.[uid] !== undefined &&
    s.studentAccessFrom?.[uid] === undefined
  );
}

const ownTimesRef = (sessionId: string, s: QuizSession): DocumentReference =>
  doc(db, 'users', s.teacherUid, QUIZ_ASSIGNMENTS, sessionId);

const ownTimesIn = (data: unknown): OwnTimesByStudentUid | undefined =>
  (data as { ownTimesByStudentUid?: OwnTimesByStudentUid } | undefined)
    ?.ownTimesByStudentUid;

async function readOwnTimes(
  sessionId: string,
  s: QuizSession
): Promise<OwnTimesByStudentUid | undefined> {
  if (!Object.keys(s.studentOwnTimes ?? {}).some((u) => opensWithClass(s, u)))
    return undefined;
  try {
    return ownTimesIn((await getDoc(ownTimesRef(sessionId, s))).data());
  } catch (err) {
    logError('quizFinalizeOpenResponses.readOwnTimes', err);
    return undefined;
  }
}

type ResponsePick = (
  r: QuizResponse,
  s: QuizSession,
  ownTimes: OwnTimesByStudentUid | undefined
) => boolean;

type SessionGate = (s: QuizSession | undefined) => boolean;

const isEnded: SessionGate = (s) => s?.status === 'ended';

async function finalizeOpen(
  sessionId: string,
  now: number,
  gate: SessionGate,
  pick?: ResponsePick
): Promise<void> {
  const sessionRef = doc(db, SESSIONS, sessionId);
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) return;
  const stored = sessionSnap.data() as QuizSession;
  if (!gate(stored)) return;
  const session = pick ? await withAllStudentTimes(sessionRef, stored) : stored;
  let publicQuestions: unknown = session.publicQuestions;
  if (session.questionsInContent === true) {
    const contentSnap = await getDoc(
      doc(sessionRef, QUIZ_CONTENT_COLLECTION, QUIZ_CONTENT_DOC)
    );
    publicQuestions = (contentSnap.data() as QuizSessionContent | undefined)
      ?.publicQuestions;
  }
  const questionIds = (
    Array.isArray(publicQuestions)
      ? (publicQuestions as { id?: unknown }[])
      : []
  )
    .map((q) => q?.id)
    .filter((id): id is string => typeof id === 'string');
  const completenessModel = session.completenessModel;

  const open = await getDocs(
    query(
      collection(sessionRef, RESPONSES),
      where('status', 'in', ['joined', 'in-progress'])
    )
  );
  const ownTimes = pick ? await readOwnTimes(sessionId, session) : undefined;
  const docs = open.docs.filter((d) => {
    const r = d.data() as QuizResponse;
    return (!pick || pick(r, session, ownTimes)) && !isUnopenedScanRow(r);
  });
  await turnInResponses(docs, { questionIds, completenessModel }, now, {
    whileFrozen: { sessionId, gate, pick },
  });
}

export async function turnInResponses(
  docs: readonly QueryDocumentSnapshot[],
  session: { questionIds: readonly string[]; completenessModel?: number },
  now: number,
  opts: {
    whileFrozen?: { sessionId: string; gate: SessionGate; pick?: ResponsePick };
  } = {}
): Promise<void> {
  const { whileFrozen } = opts;
  const results = await Promise.allSettled(
    docs.map((d) =>
      runTransaction(db, async (tx) => {
        if (whileFrozen) {
          const sessionRef = doc(db, SESSIONS, whileFrozen.sessionId);
          const parent = await tx.get(sessionRef);
          const stored = parent.data() as QuizSession | undefined;
          if (!stored || !whileFrozen.gate(stored)) return;
          const r = d.data() as QuizResponse;
          const s = whileFrozen.pick
            ? await withStudentTimesIn(tx, sessionRef, stored, r.studentUid)
            : stored;
          if (whileFrozen.pick && opensWithClass(s, r.studentUid)) {
            const own = await tx.get(ownTimesRef(whileFrozen.sessionId, s));
            if (!whileFrozen.pick(r, s, ownTimesIn(own.data()))) return;
          }
        }
        const fresh = await tx.get(d.ref);
        if (!fresh.exists()) return;
        const update = buildTeacherSubmitUpdate(
          fresh.data() as QuizResponse,
          session,
          now
        );
        if (update) tx.update(d.ref, update);
      })
    )
  );
  const failed = results.find(
    (r): r is PromiseRejectedResult => r.status === 'rejected'
  );
  if (failed) throw failed.reason;
}
