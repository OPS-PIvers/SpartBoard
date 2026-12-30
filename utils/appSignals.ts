import { isChunkLoadError } from '@/utils/chunkLoadError';
import { setErrorSink } from '@/utils/logError';

interface ErrorRow {
  kind: 'error';
  scope: string;
  code: string;
  page: string;
  count: number;
}

interface HelpSearchRow {
  kind: 'help-search';
  query: string;
}

type Row = ErrorRow | HelpSearchRow;

const FLUSH_MS = 20_000;
const FLUSH_SPREAD_MS = 40_000;
const MAX_ROWS = 10;
const MAX_FLUSHES_PER_PAGE = 15;
const CODE_ERRORS = new Set(['TypeError', 'ReferenceError', 'RangeError']);
const ERROR_SHAPES: readonly [string, RegExp][] = [
  ['read-missing-value', /cannot read propert|undefined is not an object/i],
  ['not-a-function', /is not a function/i],
  ['not-defined', /is not defined/i],
  ['not-iterable', /not iterable/i],
  ['network', /failed to fetch|load failed|networkerror/i],
  ['stack-overflow', /call stack/i],
];
const NOISE = /ResizeObserver loop|Script error|AbortError|The user aborted/;

const pending = new Map<string, Row>();
let timer: ReturnType<typeof setTimeout> | null = null;
let flushes = 0;
let installed = false;

async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const rows = [...pending.values()].slice(0, MAX_ROWS);
  pending.clear();
  if (rows.length === 0 || flushes >= MAX_FLUSHES_PER_PAGE) return;
  flushes += 1;
  try {
    const [{ httpsCallable }, { functions, auth, isAuthBypass }] =
      await Promise.all([
        import('firebase/functions'),
        import('@/config/firebase'),
      ]);
    if (isAuthBypass || !auth.currentUser) return;
    await httpsCallable(functions, 'recordAppSignalsV1')({ rows });
  } catch {
    return;
  }
}

function queue(key: string, row: Row): void {
  if (flushes >= MAX_FLUSHES_PER_PAGE) return;
  const prev = pending.get(key);
  if (prev?.kind === 'error') prev.count += 1;
  else if (!prev && pending.size < MAX_ROWS) pending.set(key, row);
  timer ??= setTimeout(
    () => void flush(),
    FLUSH_MS + Math.random() * FLUSH_SPREAD_MS
  );
}

const errorCode = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string' && code) return code;
  return error instanceof Error ? error.name : 'unknown';
};

export function countAppError(scope: string, error: unknown): void {
  if (navigator.onLine === false || isChunkLoadError(error)) return;
  const message = error instanceof Error ? error.message : String(error);
  const code = errorCode(error);
  if (NOISE.test(message) || code === 'AbortError') return;
  const page = `/${window.location.pathname.split('/')[1] ?? ''}`.toLowerCase();
  queue(`${scope}|${code}`, { kind: 'error', scope, code, page, count: 1 });
}

function countUncaught(error: unknown): void {
  const scope =
    error instanceof Error && CODE_ERRORS.has(error.name)
      ? `Uncaught.${(ERROR_SHAPES.find(([, shape]) => shape.test(error.message)) ?? ['other'])[0]}`
      : 'Uncaught';
  countAppError(scope, error);
}

export function countEmptyHelpSearch(query: string): void {
  const text = query.trim().toLowerCase();
  if (text.length < 3) return;
  queue(`help|${text}`, { kind: 'help-search', query: text });
}

export function installAppSignals(): void {
  if (installed) return;
  installed = true;
  setErrorSink(countAppError);
  window.addEventListener('error', (e) => {
    if (e.error) countUncaught(e.error);
  });
  window.addEventListener('unhandledrejection', (e) => countUncaught(e.reason));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
}

export const flushAppSignalsForTest = flush;
