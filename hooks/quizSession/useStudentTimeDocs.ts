import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  doc,
  getDoc,
  onSnapshot,
  type DocumentReference,
} from 'firebase/firestore';
import { auth, db } from '@/config/firebase';
import {
  hasStudentTimesDoc,
  readsStudentTimeDocs,
  withStudentTimeDocs,
  type StudentTimeDocs,
} from '@/functions/src/shared/studentTimeDocs';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import type { PeriodAccessSessionFields, QuizSession } from '@/types';
import { logError } from '@/utils/logError';
import {
  studentTimesCollection,
  studentTimesRef,
} from '@/utils/studentTimeDocs';

const RETRY_STEP_MS = 1000;
const MAX_RETRY_MS = 15_000;
const NO_DOCS: StudentTimeDocs = {};

interface Loaded {
  sessionId: string;
  docs: StudentTimeDocs;
}

const sessionRefOf = (sessionId: string): DocumentReference =>
  doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);

export function listenWithRetry(
  listen: (failed: (err: unknown) => void) => () => void,
  source: string
): () => void {
  let stop: () => void = () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const start = (tries: number) => {
    stop = listen((err) => {
      if (tries === 0) logError(source, err);
      timer = setTimeout(
        () => start(tries + 1),
        Math.min(RETRY_STEP_MS * (tries + 1), MAX_RETRY_MS)
      );
    });
  };
  start(0);
  return () => {
    clearTimeout(timer);
    stop();
  };
}

export function useAllStudentTimes(
  sessionId: string | null | undefined,
  session: QuizSession | null
): QuizSession | null {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const hidden = readsStudentTimeDocs(session);
  useEffect(() => {
    if (!sessionId || !hidden) return;
    return listenWithRetry(
      (failed) =>
        onSnapshot(
          studentTimesCollection(sessionRefOf(sessionId)),
          (snap) =>
            setLoaded({
              sessionId,
              docs: Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])),
            }),
          failed
        ),
      'useAllStudentTimes'
    );
  }, [sessionId, hidden]);
  const docs = loaded?.sessionId === sessionId ? loaded?.docs : undefined;
  return useMemo(
    () => session && withStudentTimeDocs(session, docs ?? NO_DOCS),
    [session, docs]
  );
}

export function useOwnStudentTimes(
  joinedSessionId: string | null,
  session: QuizSession | null
): {
  session: QuizSession | null;
  withOwnTimes: (
    sessionId: string,
    data: QuizSession,
    uid: string
  ) => Promise<QuizSession>;
} {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const sessionId = readsStudentTimeDocs(session) ? joinedSessionId : null;
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!sessionId || !uid || !hasStudentTimesDoc(uid)) return;
    return listenWithRetry(
      (failed) =>
        onSnapshot(
          studentTimesRef(sessionRefOf(sessionId), uid),
          (snap) => setLoaded({ sessionId, docs: { [uid]: snap.data() } }),
          failed
        ),
      'useOwnStudentTimes'
    );
  }, [sessionId]);
  const docs = loaded?.sessionId === sessionId ? loaded?.docs : undefined;
  const merged = useMemo(
    () => session && withStudentTimeDocs(session, docs ?? NO_DOCS),
    [session, docs]
  );
  const withOwnTimes = useCallback(
    async (id: string, data: QuizSession, uid: string) => {
      if (!readsStudentTimeDocs(data) || !hasStudentTimesDoc(uid)) return data;
      try {
        const snap = await getDoc(studentTimesRef(sessionRefOf(id), uid));
        const own: StudentTimeDocs = { [uid]: snap.data() };
        setLoaded({ sessionId: id, docs: own });
        return withStudentTimeDocs(data, own);
      } catch (err) {
        logError('useOwnStudentTimes.join', err);
        return data;
      }
    },
    []
  );
  return { session: merged, withOwnTimes };
}

interface TimedRow {
  sessionId: string;
  periodGate?: PeriodAccessSessionFields;
}

export function useRowsWithOwnTimes<T extends TimedRow>(
  rows: T[],
  uid: string | null
): T[] {
  const [docs, setDocs] = useState<Record<string, StudentTimeDocs>>({});
  const hiddenKey = rows
    .filter((r) => readsStudentTimeDocs(r.periodGate))
    .map((r) => r.sessionId)
    .sort()
    .join('|');
  useEffect(() => {
    if (!uid || hiddenKey === '' || !hasStudentTimesDoc(uid)) return;
    const stops = hiddenKey.split('|').map((sessionId) =>
      listenWithRetry(
        (failed) =>
          onSnapshot(
            studentTimesRef(sessionRefOf(sessionId), uid),
            (snap) =>
              setDocs((prev) => ({
                ...prev,
                [sessionId]: { [uid]: snap.data() },
              })),
            failed
          ),
        'useRowsWithOwnTimes'
      )
    );
    return () => stops.forEach((stop) => stop());
  }, [hiddenKey, uid]);
  return useMemo(
    () =>
      hiddenKey === ''
        ? rows
        : rows.map((row) => {
            const own = uid ? docs[row.sessionId]?.[uid] : undefined;
            return row.periodGate && uid && own
              ? {
                  ...row,
                  periodGate: withStudentTimeDocs(row.periodGate, {
                    [uid]: own,
                  }),
                }
              : row;
          }),
    [rows, hiddenKey, docs, uid]
  );
}
