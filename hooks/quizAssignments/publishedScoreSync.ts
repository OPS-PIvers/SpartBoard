import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  collection,
  deleteField,
  doc,
  FieldValue,
  getDoc,
  runTransaction,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  QuizData,
  QuizResponse,
  QuizScoreVisibility,
  QuizSessionOptions,
} from '@/types';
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
  classPublishPatcher,
} from './publishGrading';
import { refreshScoreOnSubmitKey } from './refreshScoreKey';
import { QUIZ_ASSIGNMENTS_COLLECTION, readSessionSections } from './writers';

/** Builds one response's publish patch from its current data. */
export type PublishPatcher<T> = (
  data: T,
  responseKey: string
) => Record<string, unknown>;

/** How one assignment kind publishes: where its responses live and which ones a publish keeps current. */
export interface PublishedScoreSource<T> {
  sessionsCollection: string;
  /** Only a submitted response is synced; an open one is the student's to write. */
  syncs: (data: T) => boolean;
  /** The publish patch builder from the assignment as saved now; null once it is unpublished. */
  patcher: () => Promise<PublishedPatcher<T> | null>;
}

/** A patch builder and the published level it was built for. */
export interface PublishedPatcher<T> {
  patch: PublishPatcher<T>;
  visibility: string;
}

const isDelete = (value: unknown): boolean =>
  value instanceof FieldValue && value.isEqual(deleteField());

/** The fields a publish patch would change on this response; null when its published copy is current. */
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

/** Rewrites published responses whose scores, verdicts or key no longer match a publish; returns how many changed. */
export async function syncPublishedResponses<T extends object>(
  assignmentId: string,
  source: PublishedScoreSource<T>,
  /** Only these responses; omitted reads every response. */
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
          // An unpublish or a new level since the patcher loaded stops this write.
          const session = await tx.get(sessionRef);
          if (session.data()?.scoreVisibility !== published.visibility)
            return false;
          const snap = await tx.get(ref);
          const data = snap.data() as T | undefined;
          if (!data || !source.syncs(data)) return false;
          const drift = publishDrift(data, patcher(data, snap.id));
          if (!drift) return false;
          tx.update(ref, drift);
          return true;
        })
      )
    );
    for (const r of results) {
      if (r.status === 'fulfilled') changed += r.value ? 1 : 0;
      else failures.push(r.reason);
    }
  }
  // One bad response never stops the rest; the first failure is still reported.
  if (failures.length) throw failures[0];
  return changed;
}

/** The class publish's patch builder for a published quiz, or null when it is unpublished or its key can't be trusted. */
export async function loadPublishedPatcher(
  userId: string,
  assignmentId: string,
  quizData: QuizData
): Promise<PublishedPatcher<QuizResponse> | null> {
  const [assignmentSnap, sections] = await Promise.all([
    getDoc(doc(db, 'users', userId, QUIZ_ASSIGNMENTS_COLLECTION, assignmentId)),
    readSessionSections(assignmentId),
  ]);
  const assignment = assignmentSnap.data();
  const visibility = assignment?.scoreVisibility as
    QuizScoreVisibility | undefined;
  if (!assignment || !visibility || visibility === 'none') return null;
  // A frozen copy whose current keys didn't load would grade with the old key.
  if (
    typeof assignmentFrozenFileId(assignment) === 'string' &&
    !hasEveryCurrentAnswerKey(quizData)
  )
    return null;
  return {
    visibility,
    patch: classPublishPatcher(
      quizData,
      { ...buildResponseGradingContext(quizData, assignment), sections },
      {
        visibility,
        // Read per response, so two tabs agree on whether an override has expired.
        now: Date.now,
        showExplanations:
          (assignment.sessionOptions as QuizSessionOptions | undefined)
            ?.showExplanations === true,
      }
    ),
  };
}

/** A published quiz as a sync source. */
export const quizPublishedSource = (
  userId: string,
  assignmentId: string,
  quizData: QuizData
): PublishedScoreSource<QuizResponse> => ({
  sessionsCollection: QUIZ_SESSIONS_COLLECTION,
  syncs: (data) => data.status === 'completed',
  patcher: () => loadPublishedPatcher(userId, assignmentId, quizData),
});

/** Regrades a published quiz's responses, and the server key its instant score and gradebook use. */
export async function syncPublishedQuizScores(opts: {
  userId: string;
  assignmentId: string;
  /** The quiz this assignment grades against, under today's answer keys. */
  quizData: QuizData;
  responseKeys?: readonly string[];
}): Promise<number> {
  const { userId, assignmentId, quizData } = opts;
  const source = quizPublishedSource(userId, assignmentId, quizData);
  const changed = await syncPublishedResponses(
    assignmentId,
    source,
    opts.responseKeys
  );
  if (changed > 0 || !opts.responseKeys)
    await refreshScoreOnSubmitKey(userId, assignmentId, quizData);
  return changed;
}

const SYNC_DEBOUNCE_MS = 1500;

/** Keeps a published assignment's student scores current while its owner has it open. */
export function usePublishedScoreSync<T extends object>(opts: {
  /** Set only while the signed-in teacher owns a published assignment. */
  assignmentId: string | undefined;
  /** The owner's live responses, each with its doc id. */
  responses: readonly (T & { _responseKey?: string })[];
  /** Loads the assignment's content and returns its sync source; null skips syncing. */
  loadSource: () => Promise<PublishedScoreSource<T> | null>;
  /** Changes when the content or publish settings may have changed, so they load again. */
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

  // A load for an older version never syncs, even while its reload is pending or failed.
  const current =
    assignmentId && loaded?.id === assignmentId && loaded.version === version
      ? loaded
      : null;
  // Responses already checked against this load, by their whole content.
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
        // A failed write is checked again on the next change.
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
