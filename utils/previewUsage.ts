// Once-a-day reports of which previews a teacher has on and which they used, for the admin Previews counts.
import type { GlobalFeature } from '@/types';

const STORE_KEY = 'spart.previewUsage.v1';
const FLUSH_MS = 5000;

interface Sent {
  day: string;
  reach: string[];
  used: string[];
}

const today = () => new Date().toLocaleDateString('en-CA');

function readSent(): Sent {
  const empty: Sent = { day: today(), reach: [], used: [] };
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<Sent>;
    if (parsed.day !== empty.day) return empty;
    return {
      day: empty.day,
      reach: Array.isArray(parsed.reach) ? parsed.reach : [],
      used: Array.isArray(parsed.used) ? parsed.used : [],
    };
  } catch {
    return empty;
  }
}

function writeSent(sent: Sent): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(sent));
  } catch {
    // Storage blocked: the next load may report again, which the server dedupes.
  }
}

const pending = { reach: new Set<string>(), used: new Set<string>() };
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush(): Promise<void> {
  timer = null;
  const sent = readSent();
  const reach = [...pending.reach].filter((id) => !sent.reach.includes(id));
  const used = [...pending.used].filter((id) => !sent.used.includes(id));
  pending.reach.clear();
  pending.used.clear();
  if (reach.length === 0 && used.length === 0) return;
  try {
    // Loaded here so widgets that mark use don't pull Firebase into their tests.
    const [{ httpsCallable }, { functions, isAuthBypass }] = await Promise.all([
      import('firebase/functions'),
      import('@/config/firebase'),
    ]);
    if (isAuthBypass) return;
    await httpsCallable(functions, 'recordPreviewUseV1')({ reach, used });
    writeSent({
      day: sent.day,
      reach: [...new Set([...sent.reach, ...reach, ...used])],
      used: [...new Set([...sent.used, ...used])],
    });
  } catch {
    // Counts are best effort; tomorrow's report covers a missed day.
  }
}

function schedule(): void {
  if (timer || typeof window === 'undefined') return;
  timer = setTimeout(() => void flush(), FLUSH_MS);
}

/** The previews this teacher has on right now. */
export function reportPreviewReach(ids: readonly GlobalFeature[]): void {
  ids.forEach((id) => pending.reach.add(id));
  schedule();
}

/** Previews whose main action calls markPreviewUsed; only these show a used count. */
export const PREVIEW_USE_TRACKED: ReadonlySet<GlobalFeature> =
  new Set<GlobalFeature>([
    'quiz-live-view',
    'mini-app-share-link',
    'clock-analog-face',
    'group-maker-looks',
    'pdf-page-drawing',
  ]);

/** Call from a preview's main action, and add the id to PREVIEW_USE_TRACKED. */
export function markPreviewUsed(id: GlobalFeature): void {
  pending.used.add(id);
  schedule();
}

/** Test hook: sends anything queued now. */
export const flushPreviewUsageForTest = flush;
