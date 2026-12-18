import type { NextUpQueueItem } from '@/types';
import { nextUpQueueReducer, type NextUpQueueAction } from './nextUpQueueUtils';

type WriteQueue = (queue: NextUpQueueItem[]) => Promise<void>;

export interface NextUpQueueStore {
  getQueue: () => NextUpQueueItem[];
  subscribe: (listener: () => void) => () => void;
  dispatch: (action: NextUpQueueAction, write: WriteQueue) => Promise<void>;
  load: (download: () => Promise<NextUpQueueItem[]>) => Promise<void>;
  clear: () => void;
}

export function createNextUpQueueStore(): NextUpQueueStore {
  let queue: NextUpQueueItem[] = [];
  let version = 0;
  let pendingWrites = 0;
  let chain: Promise<void> = Promise.resolve();
  let lastWrite: Promise<void> = Promise.resolve();
  let lastWriteFailed = false;
  let unsavedJoins = false;
  const joinedIds = new Set<string>();
  const listeners = new Set<() => void>();

  const set = (next: NextUpQueueItem[]) => {
    if (next === queue) return;
    queue = next;
    listeners.forEach((listener) => listener());
  };

  return {
    getQueue: () => queue,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch: (rawAction, write) => {
      let action = rawAction;
      if (action.type === 'joined') {
        const entries = action.entries.filter((e) => !joinedIds.has(e.id));
        entries.forEach((e) => joinedIds.add(e.id));
        action = { type: 'joined', entries };
      }
      const next = nextUpQueueReducer(queue, action);
      if (next === queue && !lastWriteFailed) return lastWrite;
      if (next !== queue) {
        version++;
        set(next);
      }
      pendingWrites++;
      const isJoin = action.type === 'joined';
      const done = chain.then(() => write(next));
      lastWrite = done;
      done.then(
        () => {
          if (lastWrite !== done) return;
          lastWriteFailed = false;
          unsavedJoins = false;
        },
        () => {
          if (isJoin) unsavedJoins = true;
          if (lastWrite === done) lastWriteFailed = true;
        }
      );
      chain = done
        .catch(() => undefined)
        .finally(() => {
          pendingWrites--;
        });
      return done;
    },
    load: async (download) => {
      const startVersion = version;
      const startedIdle = pendingWrites === 0;
      const loaded = await download();
      if (
        startedIdle &&
        pendingWrites === 0 &&
        version === startVersion &&
        !unsavedJoins
      ) {
        lastWriteFailed = false;
        lastWrite = Promise.resolve();
        set(loaded);
      }
    },
    clear: () => {
      joinedIds.clear();
      lastWriteFailed = false;
      unsavedJoins = false;
      version++;
      set([]);
    },
  };
}

const stores = new Map<string, NextUpQueueStore>();

export function getNextUpQueueStore(widgetId: string): NextUpQueueStore {
  let store = stores.get(widgetId);
  if (!store) {
    store = createNextUpQueueStore();
    stores.set(widgetId, store);
  }
  return store;
}
