// Committed recordings kept on the device until SpartBoard has them, so Submit or a closed tab can't lose one.

import type { QuizMediaUploadJob } from './quizMediaUpload';

const DB_NAME = 'spartboard-recording-outbox';
const STORE = 'uploads';

/** How long an unsent recording waits on the device for the student to come back. */
export const RECORDING_OUTBOX_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** How long another student's unsent recording stays once a different student signs in on the device. */
export const RECORDING_OUTBOX_OTHER_STUDENT_TTL_MS = 2 * 24 * 60 * 60 * 1000;

export interface OutboxEntry extends QuizMediaUploadJob {
  savedAt: number;
}

export interface RecordingOutbox {
  put: (job: QuizMediaUploadJob, now: number) => Promise<void>;
  remove: (artifactId: string) => Promise<void>;
  /** This student's unsent recordings; expired ones are dropped on read. */
  list: (studentUid: string, now: number) => Promise<OutboxEntry[]>;
}

export function parseOutboxEntry(raw: unknown): OutboxEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = (k: string) => typeof r[k] === 'string' && r[k] !== '';
  if (
    !text('sessionId') ||
    !text('studentUid') ||
    !text('responseKey') ||
    !text('questionId') ||
    !text('artifactId') ||
    typeof r.mimeType !== 'string' ||
    typeof r.savedAt !== 'number' ||
    !(r.blob instanceof Blob)
  )
    return null;
  return r as unknown as OutboxEntry;
}

// Past the 14-day TTL for anyone, or past the shorter one when a different student is signed in.
const isExpired = (entry: OutboxEntry, now: number, studentUid: string) =>
  now - entry.savedAt >=
  (entry.studentUid === studentUid
    ? RECORDING_OUTBOX_TTL_MS
    : RECORDING_OUTBOX_OTHER_STUDENT_TTL_MS);

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

function withStore<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore, done: (value: T) => void) => void
): Promise<T | undefined> {
  return openDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        let result: T | undefined;
        try {
          op(tx.objectStore(STORE), (value) => {
            result = value;
          });
        } catch (error) {
          db.close();
          reject(
            error instanceof Error ? error : new Error('IndexedDB failed')
          );
          return;
        }
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB failed'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB aborted'));
        };
      })
  );
}

export const indexedDbRecordingOutbox: RecordingOutbox = {
  put: (job, now) =>
    withStore('readwrite', (store) => {
      store.put({ ...job, savedAt: now }, job.artifactId);
    }).then(() => undefined),
  remove: (artifactId) =>
    withStore('readwrite', (store) => {
      store.delete(artifactId);
    }).then(() => undefined),
  list: (studentUid, now) =>
    withStore<OutboxEntry[]>('readwrite', (store, done) => {
      const found: OutboxEntry[] = [];
      done(found);
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const entry = parseOutboxEntry(cursor.value);
        if (!entry || isExpired(entry, now, studentUid)) cursor.delete();
        else if (entry.studentUid === studentUid) found.push(entry);
        cursor.continue();
      };
    }).then((v) => v ?? []),
};

/** For tests and browsers without IndexedDB; lost on reload. */
export const memoryRecordingOutbox = (): RecordingOutbox => {
  const byId = new Map<string, OutboxEntry>();
  return {
    put: (job, now) => {
      byId.set(job.artifactId, { ...job, savedAt: now });
      return Promise.resolve();
    },
    remove: (artifactId) => {
      byId.delete(artifactId);
      return Promise.resolve();
    },
    list: (studentUid, now) => {
      const found: OutboxEntry[] = [];
      for (const [id, entry] of [...byId.entries()]) {
        if (isExpired(entry, now, studentUid)) byId.delete(id);
        else if (entry.studentUid === studentUid) found.push(entry);
      }
      return Promise.resolve(found);
    },
  };
};

let fallbackOutbox: RecordingOutbox | null = null;

export const defaultRecordingOutbox = (): RecordingOutbox => {
  try {
    if (typeof indexedDB !== 'undefined') return indexedDbRecordingOutbox;
  } catch {
    // Storage-blocked contexts can throw on indexedDB access; use memory.
  }
  fallbackOutbox ??= memoryRecordingOutbox();
  return fallbackOutbox;
};
