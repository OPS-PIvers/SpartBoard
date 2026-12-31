import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { VideoActivityResponse, VideoActivitySession } from '@/types';
import { resultsPublishedToStudent } from '@/utils/quizResultsVisibility';
import {
  VA_GRADES_COLLECTION,
  vaGradeRef,
} from '@/utils/videoActivityGradeDocs';
import {
  applyVideoActivityGrades,
  type VideoActivityGradesByKey,
} from '@/utils/applyVideoActivityGrades';
import { readVideoActivityGrade } from '@/functions/src/shared/readVideoActivityGrade';
import { keptListeners, type KeptRelease } from '@/utils/keptListeners';
import { logError } from '@/utils/logError';

function logGradeReadError(
  context: string,
  err: unknown,
  sessionId: string
): void {
  if ((err as { code?: unknown } | null)?.code === 'permission-denied') return;
  logError(context, err, { sessionId });
}

export function subscribeVideoActivityGrades(
  sessionId: string,
  onGrades: (grades: VideoActivityGradesByKey) => void,
  onError?: () => void
): () => void {
  return onSnapshot(
    collection(db, 'video_activity_sessions', sessionId, VA_GRADES_COLLECTION),
    (snap) => onGrades(new Map(snap.docs.map((d) => [d.id, d.data()]))),
    (err) => {
      logGradeReadError('subscribeVideoActivityGrades', err, sessionId);
      onError?.();
    }
  );
}

const subscribeKeptGrades = keptListeners<VideoActivityGradesByKey>(
  (id, emit, fail) => subscribeVideoActivityGrades(id, emit, () => fail())
);

export function useVideoActivityGradesById(
  sessionIds: readonly string[]
): Record<string, VideoActivityGradesByKey> {
  const key = [...sessionIds].sort().join('|');
  const [byId, setById] = useState<Record<string, VideoActivityGradesByKey>>(
    {}
  );
  const [subs] = useState(() => new Map<string, KeptRelease>());
  useEffect(() => {
    const wanted = new Set(key ? key.split('|') : []);
    for (const [id, unsub] of subs)
      if (!wanted.has(id)) {
        unsub();
        subs.delete(id);
      }
    for (const id of wanted) {
      if (subs.has(id)) continue;
      subs.set(
        id,
        subscribeKeptGrades(id, (grades) =>
          setById((prev) => ({ ...prev, [id]: grades }))
        )
      );
    }
  }, [key, subs]);
  useEffect(
    () => () => {
      for (const unsub of subs.values()) unsub('linger');
      subs.clear();
    },
    [subs]
  );
  return byId;
}

export function useVideoActivityGradedResponses(
  sessionId: string | null | undefined,
  responses: VideoActivityResponse[]
): VideoActivityResponse[] {
  const listenId =
    sessionId && responses.some((r) => r.completedAt != null)
      ? sessionId
      : null;
  const [loaded, setLoaded] = useState<{
    sessionId: string;
    grades: VideoActivityGradesByKey;
  } | null>(null);

  useEffect(() => {
    if (!listenId) return;
    return subscribeVideoActivityGrades(listenId, (grades) =>
      setLoaded({ sessionId: listenId, grades })
    );
  }, [listenId]);

  const grades =
    listenId && loaded?.sessionId === listenId ? loaded.grades : null;
  return useMemo(
    () => applyVideoActivityGrades(responses, grades),
    [responses, grades]
  );
}

type MyResponseSession = Parameters<typeof resultsPublishedToStudent>[0] &
  Pick<VideoActivitySession, 'id'>;

export function useMyGradedVideoActivityResponse<
  T extends VideoActivityResponse,
>(
  session: MyResponseSession | null | undefined,
  response: T | null,
  responseDocId: string | null | undefined
): T | null {
  const sessionId = session?.id;
  const responseKey =
    session &&
    response &&
    response.completedAt != null &&
    resultsPublishedToStudent(session, response)
      ? responseDocId
      : null;
  const [loaded, setLoaded] = useState<{
    path: string;
    grade: Record<string, unknown> | undefined;
  } | null>(null);

  useEffect(() => {
    if (!sessionId || !responseKey) return;
    const path = `${sessionId}/${responseKey}`;
    return onSnapshot(
      vaGradeRef(sessionId, responseKey),
      (snap) => setLoaded({ path, grade: snap.data() }),
      (err) =>
        logGradeReadError('useMyGradedVideoActivityResponse', err, sessionId)
    );
  }, [sessionId, responseKey]);

  const grade =
    responseKey && loaded?.path === `${sessionId}/${responseKey}`
      ? loaded.grade
      : undefined;
  return useMemo(
    () => (response ? readVideoActivityGrade(response, grade) : response),
    [response, grade]
  );
}
