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
import { opensWithClass } from '@/utils/periodAccess';
import { staysOpenAtClose } from '@/utils/staysOpenAtClose';

export const END_TURN_IN_DELAY_MS = 125_000;

const SESSIONS = 'quiz_sessions';
const RESPONSES = 'responses';

export async function finalizeOpenQuizResponses(
  sessionId: string,
  now: number = Date.now()
): Promise<void> {
  await finalizeOpen(sessionId, now, isEnded, () => true);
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
  await finalizeOpen(sessionId, now, gate, (r, s) => {
    const label = s.periodAccess?.[classKey]?.label ?? '';
    return (
      responseInClass(r, classKey, label) &&
      !waitsForOwnTimes(s, r.studentUid) &&
      !staysOpenAtClose(s, r, now, { blank: false, closeAt: closedAt })
    );
  });
}

function waitsForOwnTimes(s: QuizSession, uid: string): boolean {
  return (
    s.studentOwnTimes?.[uid] !== undefined &&
    !opensWithClass(s, uid) &&
    s.studentAccessFrom?.[uid] === undefined
  );
}

type SessionGate = (s: QuizSession | undefined) => boolean;

const isEnded: SessionGate = (s) => s?.status === 'ended';

async function finalizeOpen(
  sessionId: string,
  now: number,
  gate: SessionGate,
  pick: (r: QuizResponse, s: QuizSession) => boolean
): Promise<void> {
  const sessionRef = doc(db, SESSIONS, sessionId);
  const sessionSnap = await getDoc(sessionRef);
  if (!sessionSnap.exists()) return;
  const session = sessionSnap.data() as QuizSession;
  if (!gate(session)) return;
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
  const docs = open.docs.filter((d) => {
    const r = d.data() as QuizResponse;
    return pick(r, session) && !isUnopenedScanRow(r);
  });
  await turnInResponses(docs, { questionIds, completenessModel }, now, {
    whileFrozen: { ref: sessionRef, gate },
  });
}

export async function turnInResponses(
  docs: readonly QueryDocumentSnapshot[],
  session: { questionIds: readonly string[]; completenessModel?: number },
  now: number,
  opts: { whileFrozen?: { ref: DocumentReference; gate: SessionGate } } = {}
): Promise<void> {
  const { whileFrozen } = opts;
  const results = await Promise.allSettled(
    docs.map((d) =>
      runTransaction(db, async (tx) => {
        if (whileFrozen) {
          const parent = await tx.get(whileFrozen.ref);
          if (!whileFrozen.gate(parent.data() as QuizSession | undefined))
            return;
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
