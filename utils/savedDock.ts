import { stableStringify } from '@/utils/stableStringify';

export const hasSavedDock = (
  profile: { dockItems?: unknown; dockInitialized?: unknown } | null | undefined
): boolean =>
  profile?.dockInitialized !== false &&
  (profile?.dockInitialized === true ||
    (Array.isArray(profile?.dockItems) && profile.dockItems.length > 0));

const PROFILE_RETRY_MS = [3000, 6000, 12000];
const PROFILE_RETRY_CEILING_MS = 30000;

export const profileRetryDelayMs = (failures: number): number =>
  PROFILE_RETRY_MS[failures - 1] ?? PROFILE_RETRY_CEILING_MS;

export const isProfileUnavailable = (err: unknown): boolean =>
  err instanceof Error && 'code' in err && err.code === 'unavailable';

export const unconfirmedProfileError = (): Error =>
  Object.assign(new Error('Profile not confirmed by the server'), {
    code: 'unavailable',
  });

export const readProfileUntilReachable = (
  read: () => Promise<void>,
  onFailure: (err: unknown) => void
): (() => void) => {
  let stopped = false;
  let reading = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener('online', reconnect);
  };
  const attempt = async () => {
    reading = true;
    try {
      await read();
      stop();
    } catch (err) {
      if (stopped) return;
      onFailure(err);
      if (navigator.onLine && !isProfileUnavailable(err)) {
        stop();
        return;
      }
      failures += 1;
      timer = setTimeout(() => void attempt(), profileRetryDelayMs(failures));
    } finally {
      reading = false;
    }
  };
  const reconnect = () => {
    failures = 0;
    if (reading) return;
    clearTimeout(timer);
    void attempt();
  };
  window.addEventListener('online', reconnect);
  void attempt();
  return stop;
};

const readRaw = (key: string): string | null => localStorage.getItem(key);

export const readCachedDock = (uid: string) => {
  const own = readRaw('classroom_dock_cache_uid') === uid;
  const read = (key: string) => (own ? readRaw(key) : null);
  return {
    dockItems: read('classroom_dock_items'),
    libraryOrder: read('spartboard_library_order'),
    hiddenTools: read('spartboard_hidden_tools'),
  };
};

const matchesJson = (raw: string, value: unknown): boolean => {
  try {
    return stableStringify(JSON.parse(raw)) === stableStringify(value);
  } catch {
    return false;
  }
};

export const holdsUnsavedEdit = (
  key: string,
  cached: string | null,
  saved: unknown
): boolean => {
  const current = readRaw(key);
  return (
    cached !== null &&
    current !== null &&
    current !== cached &&
    matchesJson(cached, saved)
  );
};

export const editedOnSavedCopy = (
  key: string,
  cached: string | null,
  saved: unknown,
  inThisTab: unknown
): boolean =>
  holdsUnsavedEdit(key, cached, saved) &&
  matchesJson(readRaw(key) ?? '', inThisTab);
