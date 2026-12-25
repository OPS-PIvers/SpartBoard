import { idbStoreRunner } from '@/utils/idbStore';

const run = idbStoreRunner('spartboard-meeting-audio', 'segments');

export interface QueuedSegment {
  path: string;
  blob: Blob;
  queuedAt: number;
  uid?: string;
}

export interface SegmentQueue {
  put: (segment: QueuedSegment) => Promise<void>;
  list: () => Promise<QueuedSegment[]>;
  remove: (path: string) => Promise<void>;
}

export function parseQueuedSegment(raw: unknown): QueuedSegment | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.path !== 'string' || !r.path) return null;
  if (!(r.blob instanceof Blob)) return null;
  return {
    path: r.path,
    blob: r.blob,
    queuedAt: typeof r.queuedAt === 'number' ? r.queuedAt : 0,
    ...(typeof r.uid === 'string' ? { uid: r.uid } : {}),
  };
}

export const indexedDbSegmentQueue: SegmentQueue = {
  put: (segment) =>
    run('readwrite', (s) => s.put(segment, segment.path)).then(() => undefined),
  list: () =>
    run<unknown[]>('readonly', (s) => s.getAll()).then((rows) =>
      rows
        .map(parseQueuedSegment)
        .filter((s): s is QueuedSegment => s !== null)
        .sort((a, b) => a.queuedAt - b.queuedAt)
    ),
  remove: (path) =>
    run('readwrite', (s) => s.delete(path)).then(() => undefined),
};

export const memorySegmentQueue = (): SegmentQueue => {
  const byPath = new Map<string, QueuedSegment>();
  return {
    put: (segment) => {
      byPath.set(segment.path, segment);
      return Promise.resolve();
    },
    list: () =>
      Promise.resolve(
        [...byPath.values()].sort((a, b) => a.queuedAt - b.queuedAt)
      ),
    remove: (path) => {
      byPath.delete(path);
      return Promise.resolve();
    },
  };
};

export const defaultSegmentQueue = (): SegmentQueue =>
  typeof indexedDB === 'undefined'
    ? memorySegmentQueue()
    : indexedDbSegmentQueue;
