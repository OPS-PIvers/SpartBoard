import type { WidgetType } from '@/types';

export type TourPromptSource = 'first-use' | 'widget-update';
export type TourPromptEvent = 'shown' | 'played' | 'dismissed';

interface Row {
  source: TourPromptSource;
  setId: string;
  widget: WidgetType;
  shown: number;
  played: number;
  dismissed: number;
}

const FLUSH_MS = 5000;
const pending = new Map<string, Row>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

let deps: Promise<
  [typeof import('firebase/functions'), typeof import('@/config/firebase')]
> | null = null;
const loadDeps = () =>
  (deps ??= Promise.all([
    import('firebase/functions'),
    import('@/config/firebase'),
  ]));

async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const rows = [...pending.values()];
  pending.clear();
  if (rows.length === 0) return;
  try {
    const [{ httpsCallable }, { functions, isAuthBypass }] = await loadDeps();
    if (isAuthBypass) return;
    await httpsCallable(functions, 'recordTourPromptsV1')({ rows });
  } catch {
    // Counts are best effort; a lost batch only undercounts.
  }
}

function schedule(): void {
  if (typeof window === 'undefined') return;
  void loadDeps().catch(() => undefined);
  if (!listening) {
    listening = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flush();
    });
  }
  timer ??= setTimeout(() => void flush(), FLUSH_MS);
}

export function countTourPrompt(
  source: TourPromptSource,
  widget: WidgetType,
  setId: string,
  event: TourPromptEvent
): void {
  const key = `${source}|${widget}|${setId}`;
  const row = pending.get(key) ?? {
    source,
    setId,
    widget,
    shown: 0,
    played: 0,
    dismissed: 0,
  };
  row[event] += 1;
  pending.set(key, row);
  schedule();
}

export const flushTourPromptsForTest = flush;
