import { useEffect, useMemo, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import { calcAttemptKey } from '@/functions/src/shared/quizCalculated';
import {
  servedLevelOf,
  type ServedModificationLevel,
} from '@/functions/src/shared/quizModificationLevels';
import {
  MODIFICATION_LEVELS,
  withModifiedParts,
  type ModifiedLevelDoc,
  type ModifiedLevelDocs,
} from '@/functions/src/shared/quizModifiedLevelDocs';
import type { QuizResponse, QuizSession } from '@/types';
import { logError } from '@/utils/logError';
import { fillCalcPublicQuestion } from '@/utils/quizCalcResponse';
import {
  modifiedLevelRef,
  readsModifiedLevels,
} from '@/utils/quizModifiedLevels';

const MAX_RETRIES = 3;
const RETRY_STEP_MS = 1000;
const NO_DOCS: ModifiedLevelDocs = {};

export function useModifiedLevelDocs(
  sessionId: string | null | undefined,
  level: ServedModificationLevel
): { docs: ModifiedLevelDocs; ready: boolean } {
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    docs: ModifiedLevelDocs;
  } | null>(null);

  useEffect(() => {
    if (!sessionId || level === 0) return;
    const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
    const stops = MODIFICATION_LEVELS.filter((n) => n <= level).map((n) => {
      let stop = () => undefined as void;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (value: ModifiedLevelDoc | null) =>
        setLoaded((prev) => ({
          sessionId,
          docs: {
            ...(prev?.sessionId === sessionId ? prev.docs : NO_DOCS),
            [n]: value,
          },
        }));
      const listen = (retries: number) => {
        stop = onSnapshot(
          modifiedLevelRef(sessionRef, n),
          (snap) =>
            settle(snap.exists() ? (snap.data() as ModifiedLevelDoc) : null),
          (err) => {
            if (retries < MAX_RETRIES) {
              timer = setTimeout(
                () => listen(retries + 1),
                RETRY_STEP_MS * (retries + 1)
              );
              return;
            }
            logError('[useModifiedLevelDocs] snapshot failed', err);
            settle(null);
          }
        );
      };
      listen(0);
      return () => {
        clearTimeout(timer);
        stop();
      };
    });
    return () => stops.forEach((stop) => stop());
  }, [sessionId, level]);

  const docs = loaded && loaded.sessionId === sessionId ? loaded.docs : NO_DOCS;
  return {
    docs,
    ready: MODIFICATION_LEVELS.every((n) => n > level || docs[n] !== undefined),
  };
}

function withLevelWording(
  session: QuizSession,
  docs: ModifiedLevelDocs,
  calcKey: string | undefined
): QuizSession {
  const { publicQuestions } = session;
  return {
    ...session,
    publicQuestions: withModifiedParts(
      publicQuestions.map((q) => q.calcUnfilled ?? q),
      docs
    ).map((q, i) =>
      publicQuestions[i].calcUnfilled ? fillCalcPublicQuestion(q, calcKey) : q
    ),
  };
}

function useStudentLevel(
  session: QuizSession | null,
  response: QuizResponse | null,
  isStudentRole: boolean
): { level: ServedModificationLevel; pending: boolean } {
  const hidden = readsModifiedLevels(session);
  const pointer = useStudentAssignmentPointer(
    isStudentRole ? (auth.currentUser?.uid ?? null) : null,
    session?.assignmentId ?? null,
    hidden,
    { sessionId: session?.id, teacherUid: session?.teacherUid, kind: 'quiz' }
  );
  if (!hidden) return { level: 0, pending: false };
  return {
    level: servedLevelOf(response, pointer?.override),
    pending: response?.modificationLevel === undefined && pointer === undefined,
  };
}

export function useStudentModifiedSession(
  session: QuizSession | null,
  response: QuizResponse | null,
  isStudentRole: boolean
): { session: QuizSession | null; pending: boolean } {
  const { level, pending } = useStudentLevel(session, response, isStudentRole);
  const readable = !!session && (session.publicQuestions ?? []).length > 0;
  const { docs, ready } = useModifiedLevelDocs(
    readable ? session.id : null,
    level
  );
  const calcKey = response?._responseKey
    ? calcAttemptKey(response._responseKey, response)
    : undefined;
  const merged = useMemo(
    () =>
      session && readable && level > 0
        ? withLevelWording(session, docs, calcKey)
        : session,
    [session, readable, level, docs, calcKey]
  );
  return {
    session: merged,
    pending: pending || (level > 0 && readable && !ready),
  };
}
