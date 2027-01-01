import './functionsInit';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import * as admin from './firebaseAdmin';
import { safeErr } from './safeLog';
import { GL_TOURS_COLLECTION } from './glTours';
import { COUNT_SHARDS, countShardId } from './shared/tour/tourCountDocs';
import { healthChanged, refreshTourHealth } from './webTourHealthSummary';

const pickCountsPath = (setId: string) =>
  `${GL_TOURS_COLLECTION}/${setId}/stats/${countShardId(Math.floor(Math.random() * COUNT_SHARDS))}`;

export const COUNTED_RUNS_PATH = (setId: string, uid: string) =>
  `${GL_TOURS_COLLECTION}/${setId}/counted/${uid}`;

export const MAX_COUNTED_PLAYS_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const OUT_OF_ORDER_MS = 10 * 60 * 1000;

type RunLike = { startedAt?: unknown; done?: unknown } | undefined;

export interface CountedRun {
  startedAt: number;
  done: boolean;
  at: number;
}

export interface RunCount {
  plays: number;
  finished: number;
  counted: CountedRun[];
}

const startOf = (run: RunLike): number | null =>
  Number.isInteger(run?.startedAt) ? (run?.startedAt as number) : null;

export function countRun(
  stored: readonly CountedRun[] | null,
  before: RunLike,
  after: RunLike,
  now: number
): RunCount | null {
  const startedAt = startOf(after);
  if (startedAt === null) return null;
  const done = after?.done === true;
  const earlier = startOf(before);
  const alreadyCounted =
    earlier === null || earlier > now - OUT_OF_ORDER_MS
      ? []
      : [{ startedAt: earlier, done: before?.done === true, at: 0 }];
  const counted = stored ?? alreadyCounted;
  const known = counted.find((run) => run.startedAt === startedAt);
  if (known) {
    if (!done || known.done) return null;
    return {
      plays: 0,
      finished: 1,
      counted: counted.map((run) =>
        run === known ? { ...run, done: true } : run
      ),
    };
  }
  const today = counted.filter((run) => run.at > now - DAY_MS);
  if (today.length >= MAX_COUNTED_PLAYS_PER_DAY) return null;
  return {
    plays: 1,
    finished: done ? 1 : 0,
    counted: [
      ...counted.slice(1 - MAX_COUNTED_PLAYS_PER_DAY),
      { startedAt, done, at: now },
    ],
  };
}

const mayCount = (before: RunLike, after: RunLike): boolean =>
  startOf(after) !== null &&
  (startOf(before) !== startOf(after) || before?.done !== after?.done);

async function saveRunCount(
  db: admin.firestore.Firestore,
  setId: string,
  uid: string,
  before: RunLike,
  after: RunLike,
  now: number
): Promise<void> {
  const countedRef = db.doc(COUNTED_RUNS_PATH(setId, uid));
  const countsRef = db.doc(pickCountsPath(setId));
  await db.runTransaction(async (tx) => {
    const stored = (await tx.get(countedRef)).data() as
      { runs: CountedRun[] } | undefined;
    const count = countRun(stored?.runs ?? null, before, after, now);
    if (!count) return;
    tx.set(countedRef, { runs: count.counted });
    tx.set(
      countsRef,
      {
        ...(count.plays ? { plays: inc(count.plays) } : {}),
        ...(count.finished ? { finished: inc(count.finished) } : {}),
      },
      { merge: true }
    );
  });
}

const COUNT_WAIT_MS = 1500;

const inc = (n: number) => admin.firestore.FieldValue.increment(n);

export const tourRunCounter = onDocumentWritten(
  {
    document: `${GL_TOURS_COLLECTION}/{setId}/runs/{uid}`,
    memory: '256MiB',
    maxInstances: 10,
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    const { setId, uid } = event.params;
    if (mayCount(before, after))
      await saveRunCount(
        admin.firestore(),
        setId,
        uid,
        before,
        after,
        Date.parse(event.time)
      );
    if (!healthChanged(before, after)) return;
    try {
      await refreshTourHealth(admin.firestore(), setId);
    } catch (err) {
      logger.warn('[tourCounts] tour health not saved', {
        setId,
        err: safeErr(err),
      });
    }
  }
);

export async function countPublicView(
  db: admin.firestore.Firestore,
  setId: string
): Promise<void> {
  try {
    const write = db
      .doc(pickCountsPath(setId))
      .set({ linkViews: inc(1) }, { merge: true });
    write.catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        write,
        new Promise((resolve) => {
          timer = setTimeout(resolve, COUNT_WAIT_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    logger.warn('[tourCounts] link view not counted', { err: String(err) });
  }
}
