import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  collection,
  deleteField,
  doc,
  FieldValue,
  getDoc,
  runTransaction,
  type DocumentData,
  type Transaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import {
  isFreeResponseType,
  type QuizAssignment,
  type QuizData,
  type QuizResponse,
  type QuizScoreVisibility,
  type QuizSessionOptions,
} from '@/types';
import {
  questionPoints,
  type SyncedPoints,
} from '@/functions/src/shared/syncedPoints';
import {
  questionHasRecordingSlot,
  questionIdOfGradingKey,
} from '@/utils/mediaGrading';
import { readAllDocsPaged } from '@/utils/firestorePaging';
import { logError } from '@/utils/logError';
import {
  assignmentFrozenFileId,
  hasEveryCurrentAnswerKey,
} from '@/utils/quizAssignBankDraw';
import { stableStringify } from '@/utils/stableStringify';
import { QUIZ_SESSIONS_COLLECTION } from '@/hooks/quizSession/collections';
import {
  buildResponseGradingContext,
  classPublishWriter,
  HELD_KEY_FIELDS,
  holdsAnswerKey,
  type AnswerHoldSession,
} from './publishGrading';
import { refreshPublishedKey } from './publishedKey';
import { quizGradeRef, type GradeWrite } from './gradeDocs';
import { refreshScoreOnSubmitKey } from './refreshScoreKey';
import {
  applyGradeWrite,
  QUIZ_ASSIGNMENTS_COLLECTION,
  readPublishSession,
} from './writers';

export type PublishPatcher<T> = (
  data: T,
  responseKey: string,
  session?: DocumentData
) => Record<string, unknown>;

export interface PublishedScoreSource<T> {
  sessionsCollection: string;
  syncs: (data: T) => boolean;
  patcher: () => Promise<PublishedPatcher<T> | null>;
}

export interface PublishedPatcher<T> {
  patch: PublishPatcher<T>;
  visibility: string;
  isCurrent?: (tx: Transaction) => Promise<boolean>;
  grade?: (data: T, responseKey: string) => GradeWrite;
}

const isDelete = (value: unknown): boolean =>
  value instanceof FieldValue && value.isEqual(deleteField());

export function publishDrift(
  data: object,
  patch: Record<string, unknown>
): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const [field, next] of Object.entries(patch)) {
    const current = (data as Record<string, unknown>)[field];
    const changed = isDelete(next)
      ? current !== undefined && current !== null
      : stableStringify(next) !== stableStringify(current);
    if (changed) out[field] = next;
  }
  return Object.keys(out).length > 0 ? out : null;
}

const TRANSACTION_CONCURRENCY = 10;

export async function syncPublishedResponses<T extends object>(
  assignmentId: string,
  source: PublishedScoreSource<T>,
  responseKeys?: readonly string[]
): Promise<number> {
  const published = await source.patcher();
  if (!published) return 0;
  const patcher = published.patch;
  const sessionRef = doc(db, source.sessionsCollection, assignmentId);
  const responses = collection(
    db,
    source.sessionsCollection,
    assignmentId,
    'responses'
  );
  const stale = (data: T, key: string) =>
    source.syncs(data) && publishDrift(data, patcher(data, key)) !== null;
  const refs = responseKeys
    ? responseKeys.map((key) => doc(responses, key))
    : (await readAllDocsPaged(responses))
        .filter((d) => stale(d.data() as T, d.id))
        .map((d) => d.ref);
  let changed = 0;
  const failures: unknown[] = [];
  for (let i = 0; i < refs.length; i += TRANSACTION_CONCURRENCY) {
    const results = await Promise.allSettled(
      refs.slice(i, i + TRANSACTION_CONCURRENCY).map((ref) =>
        runTransaction(db, async (tx) => {
          const session = await tx.get(sessionRef);
          if (session.data()?.scoreVisibility !== published.visibility)
            return false;
          if (published.isCurrent && !(await published.isCurrent(tx)))
            return false;
          const snap = await tx.get(ref);
          const data = snap.data() as T | undefined;
          if (!data || !source.syncs(data)) return false;
          const drift = publishDrift(
            data,
            patcher(data, snap.id, session.data())
          );
          if (!drift) return false;
          tx.update(ref, drift);
          if (published.grade)
            applyGradeWrite(tx, published.grade(data, snap.id));
          return true;
        })
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled') changed += r.value ? 1 : 0;
      else failures.push(r.reason);
    }
  }
  if (failures.length) throw failures[0];
  return changed;
}

function gradesFitPoints(
  quizData: QuizData,
  { grading }: QuizResponse,
  moved: readonly string[]
): boolean {
  const byId = new Map(quizData.questions.map((q) => [q.id, q]));
  return Object.entries(grading ?? {}).every(([key, grade]) => {
    const question = byId.get(questionIdOfGradingKey(key));
    if (!question || grade.excused) return true;
    const counts =
      grade.override === true ||
      isFreeResponseType(question.type) ||
      question.type === 'FIB' ||
      questionHasRecordingSlot(question);
    if (!counts) return true;
    return grade.pointsMax === undefined
      ? !moved.includes(question.id)
      : grade.pointsMax === questionPoints(question.points);
  });
}

type PointsRecord = Pick<QuizAssignment, 'syncedPoints'>;

export async function loadPublishedPatcher(
  userId: string,
  assignmentId: string,
  quizData: QuizData,
  loadedFor?: PointsRecord
): Promise<PublishedPatcher<QuizResponse> | null> {
  const assignmentRef = doc(
    db,
    'users',
    userId,
    QUIZ_ASSIGNMENTS_COLLECTION,
    assignmentId
  );
  const [assignmentSnap, { session, sections }] = await Promise.all([
    getDoc(assignmentRef),
    readPublishSession(assignmentId),
  ]);
  const assignment = assignmentSnap.data();
  const record = assignment?.syncedPoints as SyncedPoints | undefined;
  const visibility = assignment?.scoreVisibility as
    QuizScoreVisibility | undefined;
  if (!assignment || !visibility || visibility === 'none') return null;
  if (
    typeof assignmentFrozenFileId(assignment) === 'string' &&
    !hasEveryCurrentAnswerKey(quizData)
  )
    return null;
  if (visibility === 'score-responses-and-answers')
    await refreshPublishedKey(userId, assignmentId, quizData);
  const write = classPublishWriter(
    quizData,
    { ...buildResponseGradingContext(quizData, assignment), sections },
    {
      visibility,
      session,
      now: Date.now,
      showExplanations:
        (assignment.sessionOptions as QuizSessionOptions | undefined)
          ?.showExplanations === true,
    }
  );
  return {
    visibility,
    ...(loadedFor
      ? {
          isCurrent: async (tx: Transaction) =>
            stableStringify(
              (await tx.get(assignmentRef)).data()?.syncedPoints
            ) === stableStringify(loadedFor.syncedPoints),
        }
      : {}),
    patch: (data, key, live = session) => {
      if (record && !gradesFitPoints(quizData, data, record.moved ?? []))
        return {};
      const { patch } = write(data, key, live as AnswerHoldSession);
      if (
        data.status === 'completed' &&
        holdsAnswerKey(live as AnswerHoldSession | undefined, data)
      )
        for (const field of HELD_KEY_FIELDS) delete patch[field];
      return patch;
    },
    grade: (data, key) => ({
      ref: quizGradeRef(assignmentId, key),
      data: write(data, key).grade,
    }),
  };
}

export const quizPublishedSource = (
  userId: string,
  assignmentId: string,
  quizData: QuizData,
  loadedFor?: PointsRecord
): PublishedScoreSource<QuizResponse> => ({
  sessionsCollection: QUIZ_SESSIONS_COLLECTION,
  syncs: (data) => data.status === 'completed',
  patcher: () =>
    loadPublishedPatcher(userId, assignmentId, quizData, loadedFor),
});

export async function syncPublishedQuizScores(opts: {
  userId: string;
  assignmentId: string;
  quizData: QuizData;
  responseKeys?: readonly string[];
  loadedFor?: PointsRecord;
  refreshKey?: boolean;
}): Promise<number> {
  const { userId, assignmentId, quizData } = opts;
  const source = quizPublishedSource(
    userId,
    assignmentId,
    quizData,
    opts.loadedFor
  );
  const changed = await syncPublishedResponses(
    assignmentId,
    source,
    opts.responseKeys
  );
  if (opts.refreshKey !== false && (changed > 0 || !opts.responseKeys))
    await refreshScoreOnSubmitKey(userId, assignmentId, quizData);
  return changed;
}

const SYNC_DEBOUNCE_MS = 1500;

export function usePublishedScoreSync<T extends object>(opts: {
  assignmentId: string | undefined;
  responses: readonly (T & { _responseKey?: string })[];
  loadSource: () => Promise<PublishedScoreSource<T> | null>;
  version: unknown;
}): void {
  const { assignmentId, responses, version } = opts;
  const [loaded, setLoaded] = useState<{
    id: string;
    version: unknown;
    source: PublishedScoreSource<T>;
    patcher: PublishPatcher<T>;
  } | null>(null);
  const load = useEffectEvent(() => opts.loadSource());
  useEffect(() => {
    if (!assignmentId) return;
    let stale = false;
    void (async () => {
      try {
        const source = await load();
        const published = source ? await source.patcher() : null;
        if (!stale)
          setLoaded(
            source && published
              ? {
                  id: assignmentId,
                  version,
                  source,
                  patcher: published.patch,
                }
              : null
          );
      } catch (err) {
        logError('usePublishedScoreSync.load', err, { assignmentId });
      }
    })();
    return () => {
      stale = true;
    };
  }, [assignmentId, version]);

  const current =
    assignmentId && loaded?.id === assignmentId && loaded.version === version
      ? loaded
      : null;
  const checked = useRef<{ load: unknown; seen: Map<string, string> }>({
    load: null,
    seen: new Map(),
  });
  const sync = useEffectEvent(() => {
    if (!current || !assignmentId) return;
    if (checked.current.load !== current)
      checked.current = { load: current, seen: new Map() };
    const { seen } = checked.current;
    const keys: string[] = [];
    for (const r of responses) {
      const { _responseKey: key, ...rest } = r;
      if (!key) continue;
      const data = rest as unknown as T;
      const sig = stableStringify(data);
      if (seen.get(key) === sig) continue;
      seen.set(key, sig);
      if (
        current.source.syncs(data) &&
        publishDrift(data, current.patcher(data, key)) !== null
      )
        keys.push(key);
    }
    if (keys.length === 0) return;
    void syncPublishedResponses(assignmentId, current.source, keys).catch(
      (err: unknown) => {
        logError('usePublishedScoreSync', err, { assignmentId });
        for (const key of keys) seen.delete(key);
      }
    );
  });
  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(sync, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [current, responses]);
}
