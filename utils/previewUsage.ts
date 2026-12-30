import type { GlobalFeature } from '@/types';
import {
  PREVIEW_USE_ANCHORS,
  previewsUsedByAnchor,
} from '@/config/previewUseAnchors';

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

const switchedOn = new Set<GlobalFeature>();
let listening = false;

function countAnchorClick(event: MouseEvent): void {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const anchor = target.closest('[data-tour]')?.getAttribute('data-tour');
  if (!anchor) return;
  previewsUsedByAnchor(anchor)
    .filter((id) => switchedOn.has(id))
    .forEach(markPreviewUsed);
}

export function reportPreviewReach(ids: readonly GlobalFeature[]): void {
  switchedOn.clear();
  ids.forEach((id) => {
    pending.reach.add(id);
    switchedOn.add(id);
  });
  if (!listening && typeof document !== 'undefined') {
    listening = true;
    document.addEventListener('click', countAnchorClick, true);
  }
  schedule();
}

export const PREVIEW_USE_TRACKED: ReadonlySet<GlobalFeature> =
  new Set<GlobalFeature>([
    'quiz-live-view',
    'clock-analog-face',
    ...(Object.keys(PREVIEW_USE_ANCHORS) as GlobalFeature[]),
  ]);

export function markPreviewUsed(id: GlobalFeature): void {
  pending.used.add(id);
  schedule();
}

export const flushPreviewUsageForTest = flush;
