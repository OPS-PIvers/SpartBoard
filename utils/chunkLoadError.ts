const RELOAD_GUARD_KEY = 'spartboard:chunk-reload-attempted';
const RELOAD_GUARD_WINDOW_MS = 5 * 60 * 1000;

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const err = error as { name?: string; message?: string };
  if (err.name === 'ChunkLoadError') return true;

  const message = typeof err.message === 'string' ? err.message : '';
  if (!message) return false;

  if (message.includes('Failed to fetch dynamically imported module'))
    return true;
  if (message.includes('error loading dynamically imported module'))
    return true;
  if (message.includes('Importing a module script failed')) return true;
  if (message.includes('Loading chunk') && message.includes('failed'))
    return true;
  if (message.includes('Loading CSS chunk')) return true;
  if (message.includes('MIME type') && message.includes('text/html'))
    return true;

  return false;
}

export function neverResolvingPromise<T = never>(): Promise<T> {
  return new Promise<T>(() => {
    /* intentionally never settles — page is reloading */
  });
}

export function attemptChunkReload(): boolean {
  if (typeof window === 'undefined') return false;

  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY));
    const stored = window.sessionStorage.getItem(RELOAD_GUARD_KEY) !== null;
    if (
      stored &&
      !(last > 1e12 && Date.now() - last > RELOAD_GUARD_WINDOW_MS)
    ) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // sessionStorage can throw in privacy modes; if it does, allow the
    // reload anyway — looping is unlikely without storage to track state.
  }

  window.location.reload();
  return true;
}

let optionalLoads = 0;

export const isLoadingOptionalChunk = (): boolean => optionalLoads > 0;

export async function loadOptionalChunk<T>(load: () => Promise<T>): Promise<T> {
  optionalLoads += 1;
  try {
    return await load();
  } finally {
    optionalLoads -= 1;
  }
}

const LEAVING_WINDOW_MS = 5 * 1000;
let leavingSince: number | null = null;

export function notePageLeaving(): void {
  leavingSince = Date.now();
}

export function handlePreloadError(event: Event): void {
  if (isLoadingOptionalChunk()) return;
  event.preventDefault();
  const leavingFor =
    leavingSince === null ? LEAVING_WINDOW_MS : Date.now() - leavingSince;
  if (leavingFor >= LEAVING_WINDOW_MS) {
    attemptChunkReload();
    return;
  }
  window.setTimeout(attemptChunkReload, LEAVING_WINDOW_MS - leavingFor);
}
