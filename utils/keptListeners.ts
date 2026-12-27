export const KEEP_LISTENER_MS = 5 * 60_000;

type OpenListener<T> = (
  id: string,
  emit: (value: T) => void,
  fail: (fallback?: T) => void
) => () => void;

interface Entry<T> {
  watchers: Map<(value: T) => void, (() => void) | undefined>;
  latest?: { value: T };
  stop?: () => void;
  expiry?: ReturnType<typeof setTimeout>;
}

export type KeptRelease = (linger?: 'linger') => void;

export type KeptSubscribe<T> = (
  id: string,
  onValue: (value: T) => void,
  onFail?: () => void
) => KeptRelease;

const stores: Array<() => void> = [];
let owner: string | null = null;

export function keptListeners<T>(open: OpenListener<T>): KeptSubscribe<T> {
  const entries = new Map<string, Entry<T>>();

  stores.push(() => {
    for (const entry of entries.values()) {
      clearTimeout(entry.expiry);
      entry.stop?.();
    }
    entries.clear();
  });

  return (id, onValue, onFail) => {
    let entry = entries.get(id);
    if (entry) {
      clearTimeout(entry.expiry);
      entry.watchers.set(onValue, onFail);
      if (entry.latest) onValue(entry.latest.value);
    } else {
      const created: Entry<T> = { watchers: new Map([[onValue, onFail]]) };
      const emit = (value: T) => {
        created.latest = { value };
        for (const watcher of created.watchers.keys()) watcher(value);
      };
      entries.set(id, created);
      created.stop = open(id, emit, (fallback) => {
        clearTimeout(created.expiry);
        if (entries.get(id) === created) entries.delete(id);
        if (fallback !== undefined) emit(fallback);
        else for (const failed of created.watchers.values()) failed?.();
      });
      entry = created;
    }
    const held = entry;
    const end = () => {
      if (entries.get(id) !== held) return;
      entries.delete(id);
      held.stop?.();
    };
    return (linger?: 'linger'): void => {
      if (!held.watchers.delete(onValue)) return;
      if (held.watchers.size > 0 || entries.get(id) !== held) return;
      if (linger) held.expiry = setTimeout(end, KEEP_LISTENER_MS);
      else end();
    };
  };
}

export function endKeptListeners(): void {
  for (const end of stores) end();
}

export function setKeptListenersOwner(uid: string | null): void {
  if (uid === owner) return;
  owner = uid;
  endKeptListeners();
}
