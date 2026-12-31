import { useContext, useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  VideoActivityAssignment,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { useVideoActivityGradesById } from '@/hooks/useVideoActivityGradedResponses';
import { videoActivityAssignedResponse } from '@/utils/assignedAdapters';
import type { AssignedResponse } from '@/utils/assignedStatus';
import { keptListeners, type KeptRelease } from '@/utils/keptListeners';
import { logError } from '@/utils/logError';
import { applyVideoActivityGrades } from '@/utils/applyVideoActivityGrades';
import {
  canScoreVideoActivityResponse,
  computeVideoActivityScorePct,
  hasNoMarkedVideoActivityScore,
  isVideoActivityResponseAwaitingGrade,
} from '@/utils/videoActivityGrading';
import { scoredVideoActivityQuestions } from '@/utils/videoActivityLive';
import { normalizeVideoActivityQuestions } from '@/utils/videoActivityNormalize';
import {
  hasEmbeddedAnswerKey,
  VA_KEY_DOC_ID,
  VA_KEY_SUBCOLLECTION,
  type VideoActivitySessionKeyDoc,
} from '@/utils/videoActivityPublicQuestions';
import { VIDEO_ACTIVITY_RUN_COLLECTIONS } from '../videoActivityLifecycle';
import { VaAssignedFixture } from './vaAssignedFixture';

export type MarkedAssignment = VideoActivityAssignment & {
  closedAt?: number | null;
  doneAt?: number | null;
};

export const isLive = (a: VideoActivityAssignment) =>
  a.sessionMode === 'teacher';
const gradingKey = (a: VideoActivityAssignment) =>
  isLive(a) ? `${a.id}:${a.status}` : a.id;

export const closedSingleLine = (a: MarkedAssignment) =>
  a.closedAt != null && Object.keys(a.periodAccess ?? {}).length === 0;

const toGrade = (
  a: MarkedAssignment,
  r: Pick<VideoActivityResponse, 'completedAt' | 'answers'>
) =>
  r.completedAt != null ||
  ((isLive(a) || closedSingleLine(a)) && (r.answers ?? []).length > 0);

const gradeOf = (qs: VideoActivityQuestion[], r: VideoActivityResponse) => {
  const answers = r.answers ?? [];
  return {
    needsGrade: isVideoActivityResponseAwaitingGrade(qs, { ...r, answers }),
    scorePct:
      canScoreVideoActivityResponse(qs, answers) &&
      !hasNoMarkedVideoActivityScore(qs, answers, r.grading)
        ? computeVideoActivityScorePct(qs, answers, r.grading)
        : null,
  };
};

export const wantsLiveData = (a: MarkedAssignment) =>
  a.mode !== 'view-only' &&
  !(
    a.status === 'inactive' &&
    (a.doneAt != null || (!!a.scoreVisibility && a.scoreVisibility !== 'none'))
  ) &&
  (a.status !== 'inactive' ||
    a.closedAt != null ||
    Object.values(a.periodAccess ?? {}).some((r) => r.closedAt != null));

const subscribeResponses = keptListeners<VideoActivityResponse[]>(
  (id, emit, fail) =>
    onSnapshot(
      collection(
        db,
        VIDEO_ACTIVITY_RUN_COLLECTIONS.sessionCollection,
        id,
        'responses'
      ),
      (snap) =>
        emit(
          snap.docs.map((d) => ({
            ...(d.data() as VideoActivityResponse),
            _responseKey: d.id,
          }))
        ),
      (err) => {
        logError('VideoActivityAssignedTab.responses', err, {
          assignmentId: id,
        });
        fail();
      }
    )
);

function useResponsesById(ids: readonly string[]) {
  const fixture = useContext(VaAssignedFixture);
  const key = fixture ? '' : ids.join('|');
  const [byId, setById] = useState<Record<string, VideoActivityResponse[]>>({});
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
        subscribeResponses(
          id,
          (list) => setById((prev) => ({ ...prev, [id]: list })),
          () =>
            setById((prev) =>
              Object.fromEntries(
                Object.entries(prev).filter(([entry]) => entry !== id)
              )
            )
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
  const gradesById = useVideoActivityGradesById(
    Object.keys(byId).filter((id) =>
      byId[id].some((r) => r.completedAt != null)
    )
  );
  const graded = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(byId).map(([id, list]) => [
          id,
          applyVideoActivityGrades(list, gradesById[id]),
        ])
      ),
    [byId, gradesById]
  );
  return fixture?.responses ?? graded;
}

const questionCache = new Map<
  string,
  Promise<VideoActivityQuestion[] | null>
>();

async function loadScoredQuestions(
  sessionId: string
): Promise<VideoActivityQuestion[] | null> {
  const sessionCollection = VIDEO_ACTIVITY_RUN_COLLECTIONS.sessionCollection;
  const snap = await getDoc(doc(db, sessionCollection, sessionId));
  if (!snap.exists()) return null;
  const session = snap.data() as VideoActivitySession;
  let questions = session.questions;
  if (!hasEmbeddedAnswerKey(session.questions)) {
    if (!session.publicQuestions) return null;
    const key = await getDoc(
      doc(db, sessionCollection, sessionId, VA_KEY_SUBCOLLECTION, VA_KEY_DOC_ID)
    );
    if (!key.exists()) return null;
    questions = normalizeVideoActivityQuestions(
      (key.data() as VideoActivitySessionKeyDoc).questions
    );
  }
  return scoredVideoActivityQuestions(session, questions);
}

function useQuestionsById(ids: readonly string[], tick: number) {
  const fixture = useContext(VaAssignedFixture);
  const [byId, setById] = useState<
    Record<string, VideoActivityQuestion[] | null>
  >({});
  const key = fixture ? '' : ids.join('|');
  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    for (const cacheKey of key.split('|')) {
      const id = cacheKey.split(':')[0];
      let pending = questionCache.get(cacheKey);
      if (!pending) {
        pending = loadScoredQuestions(id)
          .catch((err: unknown) => {
            logError('VideoActivityAssignedTab.questions', err, {
              assignmentId: id,
            });
            return null;
          })
          .then((qs) => {
            if (!qs) questionCache.delete(cacheKey);
            return qs;
          });
        questionCache.set(cacheKey, pending);
      }
      void pending.then((qs) => {
        if (!cancelled) setById((prev) => ({ ...prev, [cacheKey]: qs }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [key, tick]);
  return fixture?.questions ?? byId;
}

export interface VideoAssignedCounts {
  docs: VideoActivityResponse[];
  responses: AssignedResponse[];
  needsGrading: number | null;
}

export function useVideoAssignedCounts(
  assignments: readonly MarkedAssignment[],
  loadedIds: readonly string[],
  tick: number
): Record<string, VideoAssignedCounts | undefined> {
  const responsesById = useResponsesById(loadedIds);
  const loaded = useMemo(
    () => assignments.filter((a) => loadedIds.includes(a.id)),
    [assignments, loadedIds]
  );
  const questionsByKey = useQuestionsById(
    useMemo(
      () =>
        loaded
          .filter(
            (a) =>
              wantsLiveData(a) &&
              (responsesById[a.id] ?? []).some((r) => toGrade(a, r))
          )
          .map(gradingKey),
      [loaded, responsesById]
    ),
    tick
  );
  return useMemo(() => {
    const out: Record<string, VideoAssignedCounts | undefined> = {};
    for (const a of loaded) {
      const docs = responsesById[a.id];
      if (!docs) continue;
      const qs = questionsByKey[gradingKey(a)];
      const due = docs.filter((r) => toGrade(a, r));
      out[a.id] = {
        docs,
        needsGrading:
          due.length === 0
            ? 0
            : qs
              ? due.filter((r) => isVideoActivityResponseAwaitingGrade(qs, r))
                  .length
              : null,
        responses: docs.map((r) => {
          const base = videoActivityAssignedResponse(r);
          return base.submitted && qs ? { ...base, ...gradeOf(qs, r) } : base;
        }),
      };
    }
    return out;
  }, [loaded, responsesById, questionsByKey]);
}
