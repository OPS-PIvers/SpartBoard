const ONE_HOUR_MS = 60 * 60 * 1000;

export const LAST_ACTIVE_THROTTLE_MS = ONE_HOUR_MS;

export const lastActiveStorageKey = (uid: string, orgId: string): string =>
  `spart:lastActive:${uid}:${orgId}`;

const resolveStorage = (
  storage: Storage | null | undefined
): Storage | null => {
  if (storage !== undefined) return storage;
  return typeof localStorage === 'undefined' ? null : localStorage;
};

export const canWriteLastActive = (
  uid: string,
  orgId: string,
  nowMs: number = Date.now(),
  storage?: Storage | null
): boolean => {
  const store = resolveStorage(storage);
  if (!store) return true;

  try {
    const raw = store.getItem(lastActiveStorageKey(uid, orgId));
    if (!raw) return true;
    const lastMs = Date.parse(raw);
    if (Number.isNaN(lastMs)) return true;
    const elapsed = nowMs - lastMs;
    return elapsed < 0 || elapsed >= ONE_HOUR_MS;
  } catch {
    return true;
  }
};

export const stampLastActive = (
  uid: string,
  orgId: string,
  nowMs: number = Date.now(),
  storage?: Storage | null
): void => {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(
      lastActiveStorageKey(uid, orgId),
      new Date(nowMs).toISOString()
    );
  } catch {
    // ignore
  }
};
